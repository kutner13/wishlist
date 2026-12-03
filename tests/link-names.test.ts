// Items added by sharing a link from a phone: the Todoist task name is the bare URL.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { memoryImageStore } from '../src/lib/server/images';
import {
	cleanUrl,
	displayName,
	isLinkName,
	nameFromSlug,
	parseTask,
	storeItemName
} from '../src/lib/parse';
import { refreshPages, setItemImageIfMissing, type PageFetcher } from '../src/lib/server/offers';
import { loadPendingItems } from '../src/lib/server/enrich';
import { loadItem, loadPersonItems } from '../src/lib/server/queries';
import { syncFromTodoist } from '../src/lib/server/sync';
import type { TodoistTask } from '../src/lib/server/todoist';
import type { ItemRow } from '../src/lib/types';
import { fakeSource, sections } from './fixtures/todoist';
import { insertItem, testDb } from './helpers';

const ETSY =
	'https://www.etsy.com/listing/4525714618/fireheart-bookshelf-decor-inspired-by?ref=share_ios_native_control';
const ETSY_CLEAN = 'https://www.etsy.com/listing/4525714618/fireheart-bookshelf-decor-inspired-by';

const shared = {
	id: 't-shared',
	content: ETSY,
	description: '',
	priority: 1,
	labels: [] as string[],
	section_id: 's-kev',
	project_id: '6hRR4gXPcqj5Jm3w',
	parent_id: null,
	checked: false,
	added_at: '2026-12-03T09:00:00Z'
} as TodoistTask;

describe('readable names for link-named items', () => {
	it('spots a name that is only a link', () => {
		expect(isLinkName(ETSY)).toBe(true);
		expect(isLinkName(`  ${ETSY}  `)).toBe(true);
		expect(isLinkName('https://a.co/d/abc123')).toBe(true);
		expect(isLinkName('LEGO Technic rally car')).toBe(false);
		expect(isLinkName(`Dragon bookends ${ETSY}`)).toBe(false);
	});

	it('reads a name from the link slug', () => {
		expect(nameFromSlug(ETSY)).toBe('Fireheart bookshelf decor inspired by');
		expect(
			nameFromSlug('https://www.amazon.com/Yeti-Rambler-Tumbler-Stainless-Insulated/dp/B073WJM1NT')
		).toBe('Yeti rambler tumbler stainless insulated');
		expect(nameFromSlug('https://a.co/d/0abcDEF')).toBeNull();
		expect(nameFromSlug('https://www.amazon.com/dp/B073WJM1NT')).toBeNull();
	});

	it('falls back to the store name', () => {
		expect(storeItemName('https://a.co/d/0abcDEF')).toBe('Amazon item');
		expect(storeItemName('https://amzn.to/3xYz')).toBe('Amazon item');
		expect(storeItemName(ETSY)).toBe('Etsy item');
		expect(storeItemName('https://www.target.com/p/-/A-1')).toBe('Target item');
	});

	it('picks a title we have, then the slug, then the store', () => {
		expect(displayName(ETSY, ['Fireheart Dragon Bookend'], ETSY_CLEAN)).toBe(
			'Fireheart Dragon Bookend'
		);
		expect(displayName(ETSY, [null, undefined, ''], ETSY_CLEAN)).toBe(
			'Fireheart bookshelf decor inspired by'
		);
		expect(displayName('https://a.co/d/0abcDEF', [], 'https://a.co/d/0abcDEF')).toBe('Amazon item');
		// A title that is itself a link is not a title.
		expect(displayName(ETSY, [ETSY], ETSY_CLEAN)).toBe('Fireheart bookshelf decor inspired by');
	});

	it('never replaces a name a person typed', () => {
		expect(displayName('LEGO Technic rally car', ['Something else'])).toBe(
			'LEGO Technic rally car'
		);
		// Words typed around a link are kept; only the link goes.
		expect(displayName(`Dragon bookends ${ETSY}`, ['Something else'])).toBe('Dragon bookends');
	});

	it('shows a readable title on the site after a sync', async () => {
		const db = testDb();
		await syncFromTodoist(db, fakeSource({ sections, tasks: [shared] }), {
			now: '2026-12-03T10:00:00.000Z'
		});
		const row = (await db.first<ItemRow>(
			"SELECT * FROM items WHERE todoist_task_id = 't-shared'"
		))!;
		expect(row.product_url).toBe(ETSY_CLEAN);
		const view = (await loadItem(db, row.id))!;
		expect(view.name).toBe('Fireheart bookshelf decor inspired by');
		expect(view.productUrl).toBe(ETSY_CLEAN);

		// A title from the enrichment routine wins over the slug.
		await db.run('UPDATE items SET title = ? WHERE id = ?', 'Fireheart Dragon Bookend', row.id);
		expect((await loadItem(db, row.id))!.name).toBe('Fireheart Dragon Bookend');

		// The enrichment routine sees it as a link-named task, with its clean link.
		const pending = (await loadPendingItems(db)).find((p) => p.id === row.id)!;
		expect(pending.name_is_link).toBe(true);
		expect(pending.product_url).toBe(ETSY_CLEAN);
		expect(pending.display_name).toBe('Fireheart Dragon Bookend');
	});

	it('uses the product page title when the page fetch gets one', async () => {
		const db = testDb();
		const url = 'https://shop.example/p/123';
		const id = await insertItem(db, { name: url, product_url: url, person_id: 3 });
		const f: PageFetcher = {
			async fetchHtml() {
				return {
					status: 200,
					html: '<html><head><meta property="og:title" content="Rally Car Kit"></head></html>'
				};
			},
			async fetchBinary() {
				return null;
			}
		};
		await refreshPages(db, f, memoryImageStore(), { now: new Date('2026-12-03T10:00:00Z') });
		const items = await loadPersonItems(db, 3);
		expect(items.find((i) => i.id === id)!.name).toBe('Rally Car Kit');
	});

	it('ignores a bot-check page title', async () => {
		const db = testDb();
		const url = 'https://www.amazon.com/dp/B073WJM1NT';
		const id = await insertItem(db, { name: url, product_url: url, person_id: 3 });
		const f: PageFetcher = {
			async fetchHtml() {
				return { status: 200, html: '<html><head><title>Robot Check</title></head></html>' };
			},
			async fetchBinary() {
				return null;
			}
		};
		await refreshPages(db, f, memoryImageStore(), { now: new Date('2026-12-03T10:00:00Z') });
		expect((await loadItem(db, id))!.name).toBe('Amazon item');
	});
});

describe('tracking parameters', () => {
	it('are stripped from links', () => {
		expect(cleanUrl(ETSY)).toBe(ETSY_CLEAN);
		expect(
			cleanUrl('https://shop.example/p/1?utm_source=ig&utm_medium=social&color=red&fbclid=x#top')
		).toBe('https://shop.example/p/1?color=red');
		expect(
			cleanUrl(
				'https://www.amazon.com/gp/product/B06Y2BQ15R/ref=ox_sc_act_title_1?smid=A1N2X4ZOL32CTZ&psc=1'
			)
		).toBe('https://www.amazon.com/gp/product/B06Y2BQ15R');
		expect(cleanUrl('not a url')).toBe('not a url');
	});

	it('are stripped from the stored product link, extra store links and notes', () => {
		const p = parseTask({
			...shared,
			content: 'Dragon bookends',
			description: `${ETSY}\nhttps://www.target.com/p/x/-/A-1?ref=share&utm_source=ios\nSee also https://shop.example/a?utm_campaign=z for colours.`
		});
		expect(p.productUrl).toBe(ETSY_CLEAN);
		expect(p.extraUrls).toEqual(['https://www.target.com/p/x/-/A-1', 'https://shop.example/a']);
		expect(p.notes).toBe('See also https://shop.example/a for colours.');
	});

	it('are stripped from links already stored before this change', async () => {
		const db = testDb();
		const id = await insertItem(db, { name: 'Bookends', product_url: ETSY, person_id: 3 });
		expect((await loadItem(db, id))!.productUrl).toBe(ETSY_CLEAN);
	});
});

describe('setItemImageIfMissing', () => {
	const bin: PageFetcher = {
		async fetchHtml() {
			return { status: 0, html: null };
		},
		async fetchBinary() {
			return { contentType: 'image/jpeg', bytes: new Uint8Array([9, 9]).buffer };
		}
	};

	it('stores a photo for an item without one and keeps an existing one', async () => {
		const db = testDb();
		const images = memoryImageStore();
		const id = await insertItem(db, { name: ETSY, product_url: ETSY_CLEAN });
		expect(await setItemImageIfMissing(db, bin, images, id, 'https://i.etsystatic.com/a.jpg')).toBe(
			'stored'
		);
		const first = (await db.first<{ image_key: string }>(
			'SELECT image_key FROM items WHERE id = ?',
			id
		))!.image_key;
		expect(first).toMatch(new RegExp(`^items/${id}/`));
		expect(await setItemImageIfMissing(db, bin, images, id, 'https://i.etsystatic.com/b.jpg')).toBe(
			'kept'
		);
		expect(
			(await db.first<{ image_key: string }>('SELECT image_key FROM items WHERE id = ?', id))!
				.image_key
		).toBe(first);
	});
});

// POST /api/offers, end to end with the Cloudflare bindings replaced by test doubles.
const env = vi.hoisted(() => ({
	db: null as unknown,
	images: null as unknown
}));
vi.mock('#lib/server/env', () => ({
	db: () => env.db,
	images: () => env.images,
	secret: (name: string) => (name === 'OFFERS_API_KEY' ? 'test-key' : '')
}));

describe('POST /api/offers with title and image_url', () => {
	let db: ReturnType<typeof testDb>;
	let images: ReturnType<typeof memoryImageStore>;
	beforeEach(() => {
		db = testDb();
		images = memoryImageStore();
		env.db = db;
		env.images = images;
		vi.stubGlobal(
			'fetch',
			vi.fn(
				async () =>
					new Response(new Uint8Array([1, 2, 3]), { headers: { 'content-type': 'image/jpeg' } })
			)
		);
	});

	async function post(items: unknown[]) {
		const { POST } = await import('../src/routes/api/offers/+server');
		const request = new Request('https://wishlist.example/api/offers', {
			method: 'POST',
			headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' },
			body: JSON.stringify({ items })
		});
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
		const res = await POST({ request } as any);
		return (await res.json()) as { ok: boolean; results: Record<string, unknown>[] };
	}

	it('stores the picture and shows the title for a link-named item', async () => {
		const id = await insertItem(db, {
			todoist_task_id: 't-etsy',
			name: ETSY,
			product_url: ETSY_CLEAN,
			person_id: 3
		});
		const r = await post([
			{
				todoist_task_id: 't-etsy',
				title: 'Fireheart Dragon Bookend',
				image_url: 'https://i.etsystatic.com/a.jpg'
			}
		]);
		expect(r.results[0]).toMatchObject({
			ok: true,
			image: true,
			image_status: 'stored',
			title: true
		});
		const view = (await loadItem(db, id))!;
		expect(view.name).toBe('Fireheart Dragon Bookend');
		expect(view.imageUrl).toMatch(new RegExp(`^/img/items/${id}/`));
		expect(images.keys).toHaveLength(1);
	});

	it('keeps a photo the item already has', async () => {
		await insertItem(db, {
			todoist_task_id: 't-has-photo',
			name: ETSY,
			product_url: ETSY_CLEAN,
			image_key: 'items/1/existing.jpg'
		});
		const r = await post([
			{ todoist_task_id: 't-has-photo', image_url: 'https://x.example/b.jpg' }
		]);
		expect(r.results[0]).toMatchObject({ ok: true, image: true, image_status: 'kept' });
		expect(images.keys).toHaveLength(0);
	});

	it('never overwrites a name a person typed', async () => {
		const id = await insertItem(db, {
			todoist_task_id: 't-typed',
			name: 'Dragon bookends for Robbie',
			product_url: ETSY_CLEAN,
			person_id: 3
		});
		await post([{ todoist_task_id: 't-typed', title: 'Fireheart Dragon Bookend' }]);
		const row = (await db.first<ItemRow>('SELECT * FROM items WHERE id = ?', id))!;
		expect(row.name).toBe('Dragon bookends for Robbie');
		expect((await loadItem(db, id))!.name).toBe('Dragon bookends for Robbie');
	});

	it('leaves prices alone when only a title or picture is sent', async () => {
		const id = await insertItem(db, { todoist_task_id: 't-priced', name: ETSY });
		await post([
			{ todoist_task_id: 't-priced', offers: [{ store: 'Etsy', price_cents: 3500, url: ETSY }] }
		]);
		await post([{ todoist_task_id: 't-priced', title: 'Fireheart Dragon Bookend' }]);
		const offers = await db.all<{ url: string; price_cents: number }>(
			'SELECT url, price_cents FROM offers WHERE item_id = ?',
			id
		);
		// The offer survives, with its tracking parameter stripped.
		expect(offers).toEqual([{ url: ETSY_CLEAN, price_cents: 3500 }]);
	});

	it('rejects a title that is only a link', async () => {
		const id = await insertItem(db, { todoist_task_id: 't-badtitle', name: ETSY, person_id: 3 });
		const r = await post([{ todoist_task_id: 't-badtitle', title: ETSY }]);
		expect(r.results[0]).toMatchObject({ ok: true, title: false });
		expect((await loadItem(db, id))!.name).toBe('Fireheart bookshelf decor inspired by');
	});
});
