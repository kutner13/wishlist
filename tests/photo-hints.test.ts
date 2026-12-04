// A `photo: https://…` line in a Todoist description picks the item's picture, for stores
// that block the site's own fetch and for items whose found photo is wrong.
import { describe, expect, it } from 'vitest';
import { displayName, parseTask } from '../src/lib/parse';
import { memoryImageStore } from '../src/lib/server/images';
import { applyPhotoHints, type PageFetcher } from '../src/lib/server/offers';
import { insertItem, testDb } from './helpers';

const task = (description: string, content = 'Custom 3-birthstone ring') => ({
	id: 't1',
	content,
	description,
	priority: 1,
	labels: [],
	section_id: null
});

function fetcher(ok: boolean, calls: string[] = []): PageFetcher {
	return {
		async fetchHtml() {
			return { status: 403, html: null };
		},
		async fetchBinary(url) {
			calls.push(url);
			return ok ? { contentType: 'image/jpeg', bytes: new TextEncoder().encode(url).buffer } : null;
		}
	};
}

describe('photo line in the description', () => {
	it('is read as the photo, not as the product link or a note', () => {
		const p = parseTask(
			task(
				'https://www.etsy.com/listing/4407149284/custom-3-birthstone-ring\nphoto: https://i.etsystatic.com/1/r/il/a/2/il_1080xN.2_x.jpg\nDainty gold ring.'
			)
		);
		expect(p.photoUrl).toBe('https://i.etsystatic.com/1/r/il/a/2/il_1080xN.2_x.jpg');
		expect(p.productUrl).toBe('https://www.etsy.com/listing/4407149284/custom-3-birthstone-ring');
		expect(p.extraUrls).toEqual([]);
		expect(p.notes).toBe('Dainty gold ring.');
	});

	it('ignores a photo line that is not https', () => {
		const p = parseTask(task('photo: http://example.com/a.jpg'));
		expect(p.photoUrl).toBeNull();
	});
});

describe('applyPhotoHints', () => {
	it('replaces the current photo once per new link, and retries a link that failed', async () => {
		const db = testDb();
		const id = await insertItem(db, { name: 'Cool Hoody', image_key: 'items/1/banner.jpg' });
		await db.run(
			"UPDATE items SET photo_hint = 'https://cdn.example.com/hoody.jpg' WHERE id = ?",
			id
		);

		const failed = await applyPhotoHints(db, fetcher(false), memoryImageStore());
		expect(failed).toEqual({ applied: 0, failed: [id] });
		const kept = await db.first<{ image_key: string }>(
			'SELECT image_key FROM items WHERE id = ?',
			id
		);
		expect(kept!.image_key).toBe('items/1/banner.jpg');

		const calls: string[] = [];
		expect(await applyPhotoHints(db, fetcher(true, calls), memoryImageStore())).toEqual({
			applied: 1,
			failed: []
		});
		const row = await db.first<{ image_key: string; photo_hint_applied: string }>(
			'SELECT image_key, photo_hint_applied FROM items WHERE id = ?',
			id
		);
		expect(row!.image_key).not.toBe('items/1/banner.jpg');
		expect(row!.photo_hint_applied).toBe('https://cdn.example.com/hoody.jpg');

		await applyPhotoHints(db, fetcher(true, calls), memoryImageStore());
		expect(calls).toHaveLength(1);
	});
});

describe('long pasted names', () => {
	it('use a short product title when there is one', () => {
		const name =
			'Deal: Helteko Backseat Car Organizer, Kick Mats Back Seat Protector with Touch Screen Tablet Holder, Back Seat Organizer for Kids';
		expect(displayName(name, ['Helteko backseat organizer'], 'https://a.co/d/0aVPhf3H')).toBe(
			'Helteko backseat organizer'
		);
	});

	it('otherwise keep their first phrase', () => {
		expect(
			displayName(
				'STEAMEDBUN Kids Backpack for Boys 6-8: Toddler Backpack for Preschool Kindergarten - Boys Backpacks for Elementary',
				[],
				'https://a.co/d/02Cb3L0N'
			)
		).toBe('STEAMEDBUN Kids Backpack for Boys 6-8');
		expect(
			displayName(
				'Latitude Run® Plush Chenille Ergonomic Swivel Office Chair, 5-Level Adjustable Arms, 90°-120° Reclining Criss Cross Desk Chair with Removable Adjustable Lumbar Pillow ,300lbs | Wayfair',
				[],
				'https://www.wayfair.com/furniture/pdp/x.html'
			)
		).toBe('Latitude Run® Plush Chenille Ergonomic Swivel Office Chair');
	});

	it('leave a short typed name alone, even with a title', () => {
		expect(displayName('Sixers Hoody', ['Mitchell & Ness 76ers fleece hoodie'], null)).toBe(
			'Sixers Hoody'
		);
	});

	it('skip a long or generic title', () => {
		const name =
			'BAGSMART Hanging Compression Packing Cubes 6 Set Cruise Travel Essentials | 3-Fold Space Saving Hanging Shelves';
		expect(displayName(name, ['Robot or human?'], 'https://a.co/d/1')).toBe(
			'BAGSMART Hanging Compression Packing Cubes 6 Set Cruise Travel Essentials'
		);
	});
});
