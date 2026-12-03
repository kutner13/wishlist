import { describe, expect, it } from 'vitest';
import { OUTBOX_COMMENT_PURCHASED } from '../src/lib/config';
import { plainLine, textParts } from '../src/lib/format';
import { loadPersonItems } from '../src/lib/server/queries';
import { syncFromTodoist } from '../src/lib/server/sync';
import type { TodoistComment } from '../src/lib/server/todoist';
import { fakeSource, tasks } from './fixtures/todoist';
import { testDb } from './helpers';

const NOW = '2026-11-05T10:00:00.000Z';
const comment = (c: Partial<TodoistComment> & { id: string }): TodoistComment => ({
	item_id: 't-lego',
	content: 'Blue or green please',
	posted_at: '2026-11-03T15:00:00.000000Z',
	...c
});
const legoComments = async (db: ReturnType<typeof testDb>) =>
	(await loadPersonItems(db, 3)).find((i) => i.name.startsWith('LEGO'))!.comments;

describe('task comments', () => {
	it('shows Todoist comments on the item, oldest first', async () => {
		const db = testDb();
		const summary = await syncFromTodoist(
			db,
			fakeSource({
				comments: [
					comment({ id: 'c2', content: 'Second', posted_at: '2026-11-04T09:00:00.000000Z' }),
					comment({ id: 'c1', content: ' First ' })
				]
			}),
			{ now: NOW }
		);
		expect(summary.comments).toBe(2);
		expect((await legoComments(db)).map((c) => c.content)).toEqual(['First', 'Second']);
	});

	it("leaves out the site's own comments, deleted and empty ones, and other projects' tasks", async () => {
		const db = testDb();
		await syncFromTodoist(
			db,
			fakeSource({
				comments: [
					comment({ id: 'c1', content: OUTBOX_COMMENT_PURCHASED }),
					comment({ id: 'c2', is_deleted: true }),
					comment({ id: 'c3', content: '  ' }),
					comment({ id: 'c4', item_id: 't-paint' }),
					comment({ id: 'c5', item_id: 'some-other-project-task' })
				]
			}),
			{ now: NOW }
		);
		expect(await legoComments(db)).toEqual([]);
		expect(await db.all('SELECT * FROM item_comments')).toEqual([]);
	});

	it('follows edits and deletions', async () => {
		const db = testDb();
		await syncFromTodoist(
			db,
			fakeSource({
				comments: [comment({ id: 'c1' }), comment({ id: 'c2', content: 'Gone soon' })]
			}),
			{ now: NOW }
		);
		await syncFromTodoist(
			db,
			fakeSource({ comments: [comment({ id: 'c1', content: 'Any color' })] }),
			{ now: NOW }
		);
		expect((await legoComments(db)).map((c) => c.content)).toEqual(['Any color']);
	});

	it('keeps stored comments and still syncs when Todoist cannot list comments', async () => {
		const db = testDb();
		await syncFromTodoist(db, fakeSource({ comments: [comment({ id: 'c1' })] }), { now: NOW });
		const down = new Error('boom');
		const summary = await syncFromTodoist(db, fakeSource({ comments: down, taskComments: down }), {
			now: NOW
		});
		expect(summary.commentsError).toContain('boom');
		expect(summary.upserted).toBeGreaterThan(0);
		expect(await legoComments(db)).toHaveLength(1);
	});
});

describe('task comments when the bulk read comes back empty', () => {
	const withCount = (n: number) =>
		tasks.map((t) => (t.id === 't-lego' ? { ...t, note_count: n } : { ...t, note_count: 0 }));

	it('reads the comments of each task that says it has some', async () => {
		const db = testDb();
		const lookups: string[] = [];
		const summary = await syncFromTodoist(
			db,
			fakeSource({
				tasks: withCount(1),
				comments: [],
				taskComments: { 't-lego': [comment({ id: 'c1' })] },
				lookups
			}),
			{ now: NOW }
		);
		expect(lookups).toEqual(['t-lego']);
		expect(summary.comments).toBe(1);
		expect(summary.commentsVia).toBe('per task');
		expect((await legoComments(db)).map((c) => c.content)).toEqual(['Blue or green please']);
	});

	it('also works when the bulk read fails outright', async () => {
		const db = testDb();
		const summary = await syncFromTodoist(
			db,
			fakeSource({
				tasks: withCount(1),
				comments: new Error('bulk down'),
				taskComments: { 't-lego': [comment({ id: 'c1' })] }
			}),
			{ now: NOW }
		);
		expect(summary.comments).toBe(1);
		expect(summary.commentsError).toContain('bulk down');
	});

	it('drops a comment once the task reports none', async () => {
		const db = testDb();
		const one = { 't-lego': [comment({ id: 'c1' })] };
		await syncFromTodoist(db, fakeSource({ tasks: withCount(1), taskComments: one }), { now: NOW });
		// Another task still has a comment, so the counts are known to be live.
		const edited = withCount(0).map((t) => (t.id === 't-bags' ? { ...t, note_count: 1 } : t));
		await syncFromTodoist(db, fakeSource({ tasks: edited, taskComments: {} }), { now: NOW });
		expect(await legoComments(db)).toEqual([]);
	});

	it('spot-checks a few tasks per run when Todoist gives no counts, until all are covered', async () => {
		const db = testDb();
		const lookups: string[] = [];
		const source = fakeSource({
			comments: [],
			taskComments: { 't-lego': [comment({ id: 'c1' })] },
			lookups
		});
		// 13 tasks, 5 per run: three runs cover the whole list once.
		for (let i = 0; i < 3; i++) await syncFromTodoist(db, source, { now: NOW });
		expect(await legoComments(db)).toHaveLength(1);
		expect(new Set(lookups).size).toBe(13);
		// Later runs that look at other tasks leave it in place.
		await syncFromTodoist(db, source, { now: NOW });
		expect(await legoComments(db)).toHaveLength(1);
	});
});

describe('textParts', () => {
	it('turns web addresses into links and keeps the punctuation outside', () => {
		expect(textParts('Like this: https://www.lego.com/en-us/x. Thanks!')).toEqual([
			{ text: 'Like this: ' },
			{ text: 'lego.com', href: 'https://www.lego.com/en-us/x' },
			{ text: '. Thanks!' }
		]);
	});
	it("understands Todoist's [label](address) links", () => {
		expect(textParts('See [this one](https://example.com/a)')).toEqual([
			{ text: 'See ' },
			{ text: 'this one', href: 'https://example.com/a' }
		]);
	});
	it('gives a one-line plain preview', () => {
		expect(plainLine('Get [this one](https://example.com/a)\nmore')).toBe('Get this one');
	});
});
