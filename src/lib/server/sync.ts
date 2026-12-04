// Todoist -> site sync (SPEC §4). Upserts tasks by Todoist id, soft-deletes missing ones,
// mirrors @bought/@hidden, and turns extra description URLs into manual offers.
// Subtasks keep their parent's id; whether a parent is shown (no active children) and what
// category a child inherits are decided at read time in queries.ts, so they stay right when
// children are completed or deleted.
import {
	OUTBOX_COMMENT_ARCHIVED,
	OUTBOX_COMMENT_PURCHASED,
	OUTBOX_COMMENT_UNDONE,
	PEOPLE,
	TODOIST_PROJECT_NAME
} from '#lib/config';
import { hostnameOf, parseTask, productKey } from '#lib/parse';
import { mapSections } from '#lib/people';
import type { Db } from './db';
import { dropStalePageOffers, recomputeBest } from './offers';
import type { TodoistComment, TodoistSource, TodoistTask } from './todoist';

export interface SyncSummary {
	projectId: string;
	sectionsMatched: number;
	tasksSeen: number;
	upserted: number;
	removed: number;
	/** Task comments now shown on items. */
	comments: number;
	/** How the comments were read this run: "bulk", "per task", both, or "none found". */
	commentsVia: string;
	/** Set when a comment read or save failed; comments already stored are kept. */
	commentsError?: string;
}

export class SyncError extends Error {}

/**
 * Runs one Todoist -> site sync. Throws on a hard failure (no project, API down);
 * the caller records the sync_run row either way via `recordRun`.
 */
export async function syncFromTodoist(
	db: Db,
	todoist: TodoistSource,
	opts: { projectId?: string | null; now?: string } = {}
): Promise<SyncSummary> {
	const now = opts.now ?? new Date().toISOString();
	const projectId = opts.projectId || (await todoist.findProjectIdByName(TODOIST_PROJECT_NAME));
	if (!projectId) throw new SyncError(`Todoist project "${TODOIST_PROJECT_NAME}" not found`);

	const sections = await todoist.listSections(projectId);
	const sectionMap = mapSections(sections);
	for (const [sectionId, person] of sectionMap) {
		await db.run('UPDATE people SET todoist_section_id = ? WHERE id = ?', sectionId, person.id);
	}
	for (const person of PEOPLE) {
		if (![...sectionMap.values()].some((p) => p.id === person.id)) {
			await db.run('UPDATE people SET todoist_section_id = NULL WHERE id = ?', person.id);
		}
	}

	const tasks = await todoist.listTasks(projectId);
	const seen = new Set<string>();
	/** Todoist task id -> item id, for attaching comments. */
	const itemIds = new Map<string, number>();
	let upserted = 0;
	for (const task of tasks) {
		if (task.checked) continue;
		const person = task.section_id ? sectionMap.get(task.section_id) : undefined;
		if (!person) continue;
		const parsed = parseTask(task);
		if (!parsed.name) continue;
		seen.add(task.id);
		upserted++;
		const existing = await db.first<{ id: number; product_url: string | null }>(
			'SELECT id, product_url FROM items WHERE todoist_task_id = ?',
			task.id
		);
		const fields = [
			person.id,
			parsed.name,
			parsed.notes,
			parsed.productUrl,
			parsed.desire,
			parsed.aboutPriceCents,
			parsed.qty,
			parsed.occasion,
			JSON.stringify(parsed.categories),
			parsed.size,
			parsed.color,
			parsed.enrichedAt,
			parsed.hidden ? 1 : 0,
			parsed.boughtInTodoist ? 1 : 0,
			task.parent_id || null,
			now
		];
		let itemId: number;
		if (existing) {
			itemId = existing.id;
			await db.run(
				`UPDATE items SET person_id = ?, name = ?, notes = ?, product_url = ?, desire = ?,
				 about_price_cents = ?, qty = ?, occasion = ?, categories = ?, size = ?, color = ?,
				 enriched_at = ?, hidden = ?, bought_in_todoist = ?, parent_todoist_task_id = ?,
				 updated_at = ?, removed_at = NULL
				 WHERE id = ?`,
				...fields,
				itemId
			);
			if (!sameProduct(existing.product_url, parsed.productUrl)) {
				// The link points somewhere else: the old page's price is stale, and the new page
				// must be fetched on this run rather than when the last check ages out.
				await db.run("DELETE FROM offers WHERE item_id = ? AND source = 'page'", itemId);
				// Titles read for the old link describe the old product.
				await db.run(
					'UPDATE items SET page_checked_at = NULL, title = NULL, page_title = NULL WHERE id = ?',
					itemId
				);
				await recomputeBest(db, itemId);
			}
		} else {
			const r = await db.run(
				`INSERT INTO items (person_id, name, notes, product_url, desire, about_price_cents, qty,
				 occasion, categories, size, color, enriched_at, hidden, bought_in_todoist,
				 parent_todoist_task_id, updated_at, todoist_task_id, created_at)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
				...fields,
				task.id,
				task.added_at ?? now
			);
			itemId = r.lastRowId;
		}
		await db.run('UPDATE items SET photo_hint = ? WHERE id = ?', parsed.photoUrl, itemId);
		itemIds.set(task.id, itemId);
		await syncManualOffers(db, itemId, parsed.extraUrls, now);
	}

	// Anything active in the DB that Todoist no longer lists (completed, deleted, moved out) is removed.
	const active = await db.all<{ id: number; todoist_task_id: string }>(
		'SELECT id, todoist_task_id FROM items WHERE removed_at IS NULL'
	);
	let removed = 0;
	for (const row of active) {
		if (!seen.has(row.todoist_task_id)) {
			await db.run(
				'UPDATE items SET removed_at = ?, updated_at = ? WHERE id = ?',
				now,
				now,
				row.id
			);
			removed++;
		}
	}

	// Belt and braces for the link-change branch above: no page price may outlive its link.
	await dropStalePageOffers(db);

	const comments = await syncComments(db, todoist, tasks, itemIds);

	return {
		projectId,
		sectionsMatched: sectionMap.size,
		tasksSeen: tasks.length,
		upserted,
		removed,
		...comments
	};
}

/** Comments the site writes itself when a gift is marked or released; never shown to guests. */
const OWN_COMMENTS = new Set([
	OUTBOX_COMMENT_PURCHASED,
	OUTBOX_COMMENT_UNDONE,
	OUTBOX_COMMENT_ARCHIVED
]);

/** Per-task comment lookups allowed in one sync, to stay inside the Worker's request budget. */
const MAX_COMMENT_LOOKUPS = 15;
/** Tasks spot-checked per sync when Todoist gives no usable comment counts. */
const COMMENT_SPOT_CHECKS = 5;
const SPOT_CHECK_SETTING = 'comment_scan_offset';

/**
 * Mirrors Todoist task comments onto their items.
 *
 * Two sources, because the first one alone left real comments unread in production:
 *  1. one bulk read of every comment (cheap, one request);
 *  2. a per-task read for any task whose `note_count` says it has comments the bulk read
 *     did not deliver. If neither the bulk read nor the counts are usable, a few tasks are
 *     spot-checked each run, so every task is still covered within a couple of hours.
 * Stored comments are only replaced for tasks we have a definite answer for. Nothing here
 * can fail the sync: problems are reported in the summary and shown on the admin page.
 */
async function syncComments(
	db: Db,
	todoist: TodoistSource,
	tasks: TodoistTask[],
	itemIds: Map<string, number>
): Promise<{ comments: number; commentsVia: string; commentsError?: string }> {
	const errors: string[] = [];
	const via: string[] = [];
	const synced = tasks.filter((t) => itemIds.has(t.id));
	/** Tasks we have a definite answer for -> their comments. */
	const known = new Map<string, TodoistComment[]>();

	let bulkUseful = false;
	try {
		const all = (await todoist.listComments()).filter((c) => itemIds.has(c.item_id));
		if (all.length > 0) {
			bulkUseful = true;
			via.push('bulk');
			for (const t of synced) known.set(t.id, []);
			for (const c of all) known.get(c.item_id)!.push(c);
		}
	} catch (e) {
		errors.push(`bulk read: ${(e as Error).message ?? String(e)}`);
	}

	const counted = (t: TodoistTask) => typeof t.note_count === 'number';
	const countsLive = synced.some((t) => counted(t) && t.note_count! > 0);
	if (countsLive && !bulkUseful) {
		for (const t of synced) if (t.note_count === 0) known.set(t.id, []);
	}

	let lookups = synced.filter(
		(t) => counted(t) && t.note_count! > 0 && (known.get(t.id)?.length ?? 0) === 0
	);
	if (!bulkUseful && !countsLive && synced.length > 0) {
		// No usable signal at all: walk the list a few tasks at a time.
		const offset = Number(await readSetting(db, SPOT_CHECK_SETTING)) || 0;
		const n = Math.min(COMMENT_SPOT_CHECKS, synced.length);
		lookups = Array.from({ length: n }, (_, i) => synced[(offset + i) % synced.length]);
		await writeSetting(db, SPOT_CHECK_SETTING, String((offset + n) % synced.length));
	}
	if (lookups.length > 0) via.push('per task');
	for (const t of lookups.slice(0, MAX_COMMENT_LOOKUPS)) {
		try {
			known.set(t.id, await todoist.listTaskComments(t.id));
		} catch (e) {
			errors.push(`task ${t.id}: ${(e as Error).message ?? String(e)}`);
		}
	}

	try {
		for (const [taskId, list] of known) {
			const itemId = itemIds.get(taskId)!;
			const wanted = list.filter((c) => {
				const text = (c.content ?? '').trim();
				return !c.is_deleted && text !== '' && !OWN_COMMENTS.has(text);
			});
			const keep = new Set(wanted.map((c) => c.id));
			const stored = await db.all<{ id: number; todoist_comment_id: string }>(
				'SELECT id, todoist_comment_id FROM item_comments WHERE item_id = ?',
				itemId
			);
			for (const row of stored) {
				if (!keep.has(row.todoist_comment_id)) {
					await db.run('DELETE FROM item_comments WHERE id = ?', row.id);
				}
			}
			for (const c of wanted) {
				await db.run(
					`INSERT INTO item_comments (item_id, todoist_comment_id, content, posted_at)
					 VALUES (?, ?, ?, ?)
					 ON CONFLICT(todoist_comment_id) DO UPDATE SET
					 item_id = excluded.item_id, content = excluded.content, posted_at = excluded.posted_at`,
					itemId,
					c.id,
					c.content.trim(),
					c.posted_at || new Date().toISOString()
				);
			}
		}
	} catch (e) {
		errors.push(`saving: ${(e as Error).message ?? String(e)}`);
	}

	const total = await db.first<{ n: number }>(
		`SELECT COUNT(*) AS n FROM item_comments c JOIN items i ON i.id = c.item_id
		 WHERE i.removed_at IS NULL`
	);
	return {
		comments: total?.n ?? 0,
		commentsVia: via.join(' + ') || 'none found',
		...(errors.length ? { commentsError: errors.slice(0, 3).join('; ') } : {})
	};
}

async function readSetting(db: Db, key: string): Promise<string> {
	const r = await db.first<{ value: string }>('SELECT value FROM settings WHERE key = ?', key);
	return r?.value ?? '';
}

async function writeSetting(db: Db, key: string, value: string) {
	await db.run(
		'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
		key,
		value
	);
}

/** Same product link, tracking codes aside (null equals only null). */
function sameProduct(a: string | null, b: string | null): boolean {
	if (a === null || b === null) return a === b;
	return productKey(a) === productKey(b);
}

/** Replaces the item's manual offers with one per extra URL (store = hostname). */
async function syncManualOffers(db: Db, itemId: number, urls: string[], now: string) {
	const current = await db.all<{ id: number; url: string | null }>(
		"SELECT id, url FROM offers WHERE item_id = ? AND source = 'manual'",
		itemId
	);
	const wanted = new Set(urls);
	let changed = false;
	for (const o of current) {
		if (!o.url || !wanted.has(o.url)) {
			await db.run('DELETE FROM offers WHERE id = ?', o.id);
			changed = true;
		}
	}
	for (const url of urls) {
		if (!current.some((o) => o.url === url)) {
			await db.run(
				`INSERT INTO offers (item_id, source, store, price_cents, currency, url, fetched_at)
				 VALUES (?, 'manual', ?, NULL, 'USD', ?, ?)`,
				itemId,
				hostnameOf(url),
				url,
				now
			);
			changed = true;
		}
	}
	if (changed) await recomputeBest(db, itemId);
}

/** Inserts a sync_runs row and returns a finisher. */
export async function startRun(db: Db, kind: string, now = new Date().toISOString()) {
	const r = await db.run('INSERT INTO sync_runs (kind, started_at) VALUES (?, ?)', kind, now);
	const id = r.lastRowId;
	return {
		id,
		async finish(ok: boolean, error: string | null, detail?: unknown) {
			await db.run(
				'UPDATE sync_runs SET finished_at = ?, ok = ?, error = ?, detail = ? WHERE id = ?',
				new Date().toISOString(),
				ok ? 1 : 0,
				error,
				detail === undefined ? null : JSON.stringify(detail),
				id
			);
		}
	};
}
