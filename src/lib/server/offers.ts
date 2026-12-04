// Offers: best-price bookkeeping, the Claude price routine's API writes, and the
// product-page fetch that fills `source='page'` offers and images (SPEC §6).
import { PAGE_REFRESH_HOURS } from '#lib/config';
import { cleanUrl, hostnameOf, isLinkName, productKey } from '#lib/parse';
import type { ItemRow } from '#lib/types';
import type { Db } from './db';
import type { ImageStore } from './images';
import { parsePageMeta } from './pagemeta';

/** Marks the cheapest priced offer of an item as is_best (ties: page > claude > manual, then id). */
export async function recomputeBest(db: Db, itemId: number) {
	await db.run('UPDATE offers SET is_best = 0 WHERE item_id = ?', itemId);
	const best = await db.first<{ id: number }>(
		`SELECT id FROM offers WHERE item_id = ? AND price_cents IS NOT NULL
		 ORDER BY price_cents ASC,
		   CASE source WHEN 'page' THEN 0 WHEN 'claude' THEN 1 ELSE 2 END, id LIMIT 1`,
		itemId
	);
	if (best) await db.run('UPDATE offers SET is_best = 1 WHERE id = ?', best.id);
}

/**
 * Safety net run on every sync: a `page` offer must come from the item's current product
 * link. One fetched from an earlier link (or left behind when the link was removed) is
 * dropped, and the item is queued for a fresh page check. Catches anything the link-change
 * branch of the sync missed, including rows written before that branch existed.
 */
export async function dropStalePageOffers(db: Db): Promise<number> {
	const rows = await db.all<{
		id: number;
		item_id: number;
		url: string | null;
		product_url: string | null;
	}>(
		`SELECT o.id, o.item_id, o.url, i.product_url FROM offers o
		 JOIN items i ON i.id = o.item_id WHERE o.source = 'page'`
	);
	const touched = new Set<number>();
	for (const r of rows) {
		const stale = !r.product_url || !r.url || productKey(r.url) !== productKey(r.product_url);
		if (!stale) continue;
		await db.run('DELETE FROM offers WHERE id = ?', r.id);
		touched.add(r.item_id);
	}
	for (const itemId of touched) {
		await db.run('UPDATE items SET page_checked_at = NULL WHERE id = ?', itemId);
		await recomputeBest(db, itemId);
	}
	return touched.size;
}

export interface IncomingOffer {
	store: string;
	price_cents: number | null;
	currency?: string;
	url?: string | null;
	note?: string | null;
}

/** Replaces the item's `claude` offers with the given list. */
export async function replaceClaudeOffers(
	db: Db,
	itemId: number,
	offers: IncomingOffer[],
	now = new Date().toISOString()
) {
	await db.run("DELETE FROM offers WHERE item_id = ? AND source = 'claude'", itemId);
	for (const o of offers.slice(0, 10)) {
		if (!o.store) continue;
		await db.run(
			`INSERT INTO offers (item_id, source, store, price_cents, currency, url, note, fetched_at)
			 VALUES (?, 'claude', ?, ?, ?, ?, ?, ?)`,
			itemId,
			String(o.store).slice(0, 80),
			typeof o.price_cents === 'number' && o.price_cents >= 0 ? Math.round(o.price_cents) : null,
			(o.currency ?? 'USD').toUpperCase().slice(0, 3),
			o.url ? cleanUrl(String(o.url)).slice(0, 2000) : null,
			o.note ? String(o.note).slice(0, 300) : null,
			now
		);
	}
	await recomputeBest(db, itemId);
}

/** Longest product title kept; the cards clamp to a few lines anyway. */
const MAX_TITLE_LENGTH = 200;

/** Page titles that name a store, an error or a bot check rather than a product. */
const NOT_A_PRODUCT_TITLE =
	/^(amazon(\.com)?|etsy(\.com)?|ebay|walmart(\.com)?|target|robot check|access denied|forbidden|just a moment\W*|attention required\b.*|page not found|not found|404\b.*|error\b.*|sorry\b.*|.*captcha.*|security check|.*verify (you are|you're) (a )?human.*|sign in|log in)$/i;

/** A title fit to show: one line, no links, some letters. Null otherwise. */
export function cleanTitle(raw: unknown): string | null {
	if (typeof raw !== 'string') return null;
	const t = raw.replace(/\s+/g, ' ').trim();
	if (!t || isLinkName(t) || /https?:\/\//i.test(t) || !/\p{L}/u.test(t)) return null;
	if (NOT_A_PRODUCT_TITLE.test(t)) return null;
	return t.length > MAX_TITLE_LENGTH ? `${t.slice(0, MAX_TITLE_LENGTH - 1).trimEnd()}…` : t;
}

/**
 * Stores a product title supplied by a trusted caller. It is kept on its own column and only
 * shown while the Todoist name is a bare link, so a name a person typed always wins.
 * Returns false when the title is empty or not usable.
 */
export async function setItemTitle(db: Db, itemId: number, raw: unknown): Promise<boolean> {
	const title = cleanTitle(raw);
	if (!title) return false;
	await db.run('UPDATE items SET title = ? WHERE id = ?', title, itemId);
	return true;
}

/**
 * Like `setItemImage`, but only for an item that has no photo yet: a photo already stored
 * (from the page fetch or an earlier call) is kept. Returns 'stored', 'kept' or 'failed'.
 */
export async function setItemImageIfMissing(
	db: Db,
	fetcher: PageFetcher,
	images: ImageStore,
	itemId: number,
	imageUrl: string
): Promise<'stored' | 'kept' | 'failed'> {
	const row = await db.first<{ image_key: string | null }>(
		'SELECT image_key FROM items WHERE id = ?',
		itemId
	);
	if (row?.image_key) return 'kept';
	return (await setItemImage(db, fetcher, images, itemId, imageUrl)) ? 'stored' : 'failed';
}

export interface PageFetcher {
	/** Returns the HTML, or null when the site blocked us / timed out. Should not throw. */
	fetchHtml(url: string): Promise<{ status: number; html: string | null }>;
	fetchBinary(url: string): Promise<{ contentType: string; bytes: ArrayBuffer } | null>;
}

const UA =
	'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

export function httpPageFetcher(fetchImpl: typeof fetch = fetch, timeoutMs = 8000): PageFetcher {
	const headers = {
		'User-Agent': UA,
		Accept: 'text/html,application/xhtml+xml,image/avif,image/webp,*/*;q=0.8',
		'Accept-Language': 'en-US,en;q=0.9'
	};
	return {
		async fetchHtml(url) {
			try {
				const res = await fetchImpl(url, {
					headers,
					redirect: 'follow',
					signal: AbortSignal.timeout(timeoutMs)
				});
				if (!res.ok) return { status: res.status, html: null };
				const text = await res.text();
				return { status: res.status, html: text.slice(0, 2_000_000) };
			} catch {
				return { status: 0, html: null };
			}
		},
		async fetchBinary(url) {
			try {
				const res = await fetchImpl(url, {
					headers,
					redirect: 'follow',
					signal: AbortSignal.timeout(timeoutMs)
				});
				if (!res.ok) return null;
				const contentType = res.headers.get('content-type') ?? '';
				if (!contentType.startsWith('image/')) return null;
				const bytes = await res.arrayBuffer();
				if (bytes.byteLength > 8_000_000) return null;
				return { contentType, bytes };
			} catch {
				return null;
			}
		}
	};
}

/**
 * Stores a product photo supplied by a Claude routine (for stores that block the Worker's own
 * page fetch). Replaces the item's current image. Returns false when the URL is not https or
 * does not yield an image.
 */
export async function setItemImage(
	db: Db,
	fetcher: PageFetcher,
	images: ImageStore,
	itemId: number,
	imageUrl: string
): Promise<boolean> {
	let url: URL;
	try {
		url = new URL(imageUrl);
	} catch {
		return false;
	}
	if (url.protocol !== 'https:') return false;
	const bin = await fetcher.fetchBinary(url.toString());
	if (!bin) return false;
	const key = await images.store(itemId, bin.bytes, bin.contentType);
	await db.run('UPDATE items SET image_key = ? WHERE id = ?', key, itemId);
	return true;
}

/**
 * Downloads the picture named by each item's `photo:` line in Todoist, when that link is new,
 * and stores it in place of the current photo. A link that fails is tried again on the next
 * sync. Returns how many pictures were stored and the items whose link failed.
 */
export async function applyPhotoHints(
	db: Db,
	fetcher: PageFetcher,
	images: ImageStore
): Promise<{ applied: number; failed: number[] }> {
	const rows = await db.all<{ id: number; photo_hint: string }>(
		`SELECT id, photo_hint FROM items
		 WHERE removed_at IS NULL AND photo_hint IS NOT NULL
		 AND (photo_hint_applied IS NULL OR photo_hint_applied != photo_hint)`
	);
	let applied = 0;
	const failed: number[] = [];
	for (const row of rows) {
		if (await setItemImage(db, fetcher, images, row.id, row.photo_hint)) {
			await db.run('UPDATE items SET photo_hint_applied = ? WHERE id = ?', row.photo_hint, row.id);
			applied++;
		} else failed.push(row.id);
	}
	return { applied, failed };
}

export interface RefreshSummary {
	checked: number;
	imagesStored: number;
	offersWritten: number;
	errors: string[];
}

/**
 * Fetches product pages for items that have a URL and no page check in the last
 * PAGE_REFRESH_HOURS (or all of them with `force`). A failing page never throws; the
 * item's page_checked_at is still bumped, so a store that blocks the fetch (and so never
 * yields an image) is asked once a day, not on every 15-minute sync.
 */
export async function refreshPages(
	db: Db,
	fetcher: PageFetcher,
	images: ImageStore,
	opts: { force?: boolean; now?: Date; limit?: number } = {}
): Promise<RefreshSummary> {
	const now = opts.now ?? new Date();
	const cutoff = new Date(now.getTime() - PAGE_REFRESH_HOURS * 3_600_000).toISOString();
	const items = await db.all<ItemRow>(
		opts.force
			? 'SELECT * FROM items WHERE removed_at IS NULL AND product_url IS NOT NULL ORDER BY updated_at DESC LIMIT ?'
			: `SELECT * FROM items WHERE removed_at IS NULL AND product_url IS NOT NULL
			   AND (page_checked_at IS NULL OR page_checked_at < ?)
			   ORDER BY page_checked_at IS NOT NULL, page_checked_at LIMIT ?`,
		...(opts.force ? [opts.limit ?? 200] : [cutoff, opts.limit ?? 40])
	);
	const summary: RefreshSummary = { checked: 0, imagesStored: 0, offersWritten: 0, errors: [] };
	for (const item of items) {
		summary.checked++;
		try {
			const r = await refreshOne(db, fetcher, images, item, now);
			if (r.image) summary.imagesStored++;
			if (r.offer) summary.offersWritten++;
			if (r.error) summary.errors.push(`${item.name}: ${r.error}`);
		} catch (e) {
			summary.errors.push(`${item.name}: ${(e as Error).message}`);
		}
		await db.run('UPDATE items SET page_checked_at = ? WHERE id = ?', now.toISOString(), item.id);
	}
	return summary;
}

async function refreshOne(
	db: Db,
	fetcher: PageFetcher,
	images: ImageStore,
	item: ItemRow,
	now: Date
): Promise<{ image: boolean; offer: boolean; error: string | null }> {
	const url = item.product_url!;
	const page = await fetcher.fetchHtml(url);
	if (!page.html) {
		return { image: false, offer: false, error: `page fetch failed (${page.status || 'timeout'})` };
	}
	const meta = parsePageMeta(page.html, url);
	const pageTitle = cleanTitle(meta.title);
	if (pageTitle) await db.run('UPDATE items SET page_title = ? WHERE id = ?', pageTitle, item.id);
	let image = false;
	if (meta.image && !item.image_key) {
		const bin = await fetcher.fetchBinary(meta.image);
		if (bin) {
			const key = await images.store(item.id, bin.bytes, bin.contentType);
			await db.run('UPDATE items SET image_key = ? WHERE id = ?', key, item.id);
			image = true;
		}
	}
	let offer = false;
	if (meta.priceCents !== null) {
		await db.run("DELETE FROM offers WHERE item_id = ? AND source = 'page'", item.id);
		await db.run(
			`INSERT INTO offers (item_id, source, store, price_cents, currency, url, note, fetched_at)
			 VALUES (?, 'page', ?, ?, ?, ?, ?, ?)`,
			item.id,
			hostnameOf(url),
			meta.priceCents,
			meta.currency ?? 'USD',
			url,
			meta.title ? meta.title.slice(0, 200) : null,
			now.toISOString()
		);
		await recomputeBest(db, item.id);
		offer = true;
	}
	return { image, offer, error: null };
}
