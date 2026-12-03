import { json } from '@sveltejs/kit';
import { requireOffersKey } from '#lib/server/api-auth';
import { db, images } from '#lib/server/env';
import {
	httpPageFetcher,
	replaceClaudeOffers,
	setItemImageIfMissing,
	setItemTitle,
	type IncomingOffer
} from '#lib/server/offers';
import type { RequestHandler } from './$types';

interface Body {
	items?: {
		todoist_task_id?: string;
		item_id?: number;
		offers?: IncomingOffer[];
		image_url?: string;
		title?: string;
	}[];
}

/**
 * Claude routines: replace each item's `claude` offers, and fill in a photo and title.
 * Body: { items: [{ todoist_task_id | item_id, offers?: [{ store, price_cents, currency, url, note }],
 *   image_url?, title? }] }
 * - `image_url` (https) is downloaded and becomes the item's photo when it has none yet; a
 *   photo already stored is kept.
 * - `title` is the product's name. It is shown only while the Todoist task name is a bare link
 *   (shared from a phone); a name a person typed is never replaced.
 * - An entry without an `offers` key leaves the item's offers alone.
 */
export const POST: RequestHandler = async ({ request }) => {
	requireOffersKey(request);
	let body: Body;
	try {
		body = (await request.json()) as Body;
	} catch {
		return json({ ok: false, error: 'invalid JSON' }, { status: 400 });
	}
	if (!Array.isArray(body.items))
		return json({ ok: false, error: 'items[] required' }, { status: 400 });
	const d = db();
	const results: {
		item_id: number | null;
		todoist_task_id?: string;
		ok: boolean;
		offers: number;
		image?: boolean;
		image_status?: 'stored' | 'kept' | 'failed';
		title?: boolean;
		error?: string;
	}[] = [];
	for (const entry of body.items.slice(0, 200)) {
		const row = entry.item_id
			? await d.first<{ id: number }>('SELECT id FROM items WHERE id = ?', entry.item_id)
			: entry.todoist_task_id
				? await d.first<{ id: number }>(
						'SELECT id FROM items WHERE todoist_task_id = ?',
						entry.todoist_task_id
					)
				: null;
		if (!row) {
			results.push({
				item_id: entry.item_id ?? null,
				todoist_task_id: entry.todoist_task_id,
				ok: false,
				offers: 0,
				error: 'item not found'
			});
			continue;
		}
		const detailsOnly =
			(typeof entry.image_url === 'string' || typeof entry.title === 'string') &&
			entry.offers === undefined;
		const offers = Array.isArray(entry.offers) ? entry.offers : [];
		if (!detailsOnly) await replaceClaudeOffers(d, row.id, offers);
		const imageResult =
			typeof entry.image_url === 'string'
				? await setItemImageIfMissing(d, httpPageFetcher(), images(), row.id, entry.image_url)
				: undefined;
		const title =
			typeof entry.title === 'string' ? await setItemTitle(d, row.id, entry.title) : undefined;
		results.push({
			item_id: row.id,
			todoist_task_id: entry.todoist_task_id,
			ok: true,
			offers: detailsOnly ? 0 : offers.length,
			// true when the item has a photo after this call (just stored, or already there).
			...(imageResult === undefined
				? {}
				: { image: imageResult !== 'failed', image_status: imageResult }),
			...(title === undefined ? {} : { title })
		});
	}
	return json({ ok: true, results });
};
