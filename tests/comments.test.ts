import { describe, expect, it } from 'vitest';
import { OUTBOX_COMMENT_PURCHASED } from '../src/lib/config';
import { plainLine, textParts } from '../src/lib/format';
import { loadPersonItems } from '../src/lib/server/queries';
import { syncFromTodoist } from '../src/lib/server/sync';
import type { TodoistComment } from '../src/lib/server/todoist';
import { fakeSource } from './fixtures/todoist';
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
		const summary = await syncFromTodoist(db, fakeSource({ comments: new Error('boom') }), {
			now: NOW
		});
		expect(summary.commentsError).toBe('boom');
		expect(summary.upserted).toBeGreaterThan(0);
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
