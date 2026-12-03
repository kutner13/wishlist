// Every item should end up with a photo: the enrichment routine is told which ones lack one.
import { describe, expect, it } from 'vitest';
import { loadPendingItems } from '../src/lib/server/enrich';
import { insertItem, testDb } from './helpers';

describe('pending items without a photo', () => {
	it('lists an enriched item with no photo, marked needs_photo, and skips one that has a photo', async () => {
		const db = testDb();
		const bare = await insertItem(db, {
			name: 'Sixers Hoody',
			product_url: 'https://www.mitchellandness.com/p/1'
		});
		const pictured = await insertItem(db, {
			name: 'Whisk attachment',
			product_url: 'https://www.chefstoys.net/p/2',
			image_key: 'items/2.jpg'
		});
		await db.run("UPDATE items SET enriched_at = '2026-11-20' WHERE id IN (?, ?)", bare, pictured);

		const pending = await loadPendingItems(db);
		const ids = pending.map((p) => p.id);
		expect(ids).toContain(bare);
		expect(ids).not.toContain(pictured);
		expect(pending.find((p) => p.id === bare)!.needs_photo).toBe(true);
	});

	it('marks an unenriched item that already has a photo as not needing one', async () => {
		const db = testDb();
		const id = await insertItem(db, { name: 'New thing', image_key: 'items/9.jpg' });
		expect((await loadPendingItems(db)).find((p) => p.id === id)!.needs_photo).toBe(false);
	});
});
