// Share-sheet names that carry the store's name instead of the product's.
import { describe, expect, it } from 'vitest';
import { displayName, isLinkName, isStoreLabel, nameText, parseTask } from '../src/lib/parse';

const task = (content: string, description = '') => ({
	id: 't1',
	content,
	description,
	priority: 1,
	labels: [] as string[],
	section_id: null
});

describe('store-name link labels', () => {
	it('treats store names, domains and bot-check titles as labels, not product names', () => {
		expect(isStoreLabel('Amazon.com', 'https://a.co/d/0glamGdl')).toBe(true);
		expect(isStoreLabel('www.etsy.com', 'https://www.etsy.com/listing/1/x')).toBe(true);
		expect(isStoreLabel('Wayfair', 'https://www.wayfair.com/x')).toBe(true);
		expect(isStoreLabel('Link', 'https://example.com/x')).toBe(true);
		expect(isStoreLabel('Robot or human?', 'https://www.walmart.com/ip/1')).toBe(true);
		expect(isStoreLabel('', 'https://example.com/x')).toBe(true);
		expect(isStoreLabel('Alpine MotoSafe Tour', 'https://www.amazon.com/dp/B06Y2BQ15R')).toBe(
			false
		);
	});

	it('keeps the link when a markdown label is only the store name', () => {
		expect(nameText('[Amazon.com](https://a.co/d/0glamGdl)')).toBe('https://a.co/d/0glamGdl');
		expect(nameText('[Cozy socks](https://a.co/d/abc)')).toBe('Cozy socks');
	});

	it('a task named "[Amazon.com](link)" counts as link-named and never shows "Amazon.com"', () => {
		const p = parseTask(task('[Amazon.com](https://a.co/d/0glamGdl)'));
		expect(isLinkName(p.name)).toBe(true);
		expect(displayName(p.name, [], p.productUrl)).toBe('Amazon item');
		expect(displayName(p.name, ['Ninja Air Fryer'], p.productUrl)).toBe('Ninja Air Fryer');
	});

	it('drops a trailing "Amazon.com" link label after typed words', () => {
		const p = parseTask(task('Lego Botanical set [Amazon.com](https://a.co/d/xyz)'));
		expect(displayName(p.name, ['Something else'], p.productUrl)).toBe('Lego Botanical set');
	});

	it('takes the store name off a page title, only for the item’s own store', () => {
		expect(displayName('Wool Area Rug | Wayfair', [], 'https://www.wayfair.com/rug')).toBe(
			'Wool Area Rug'
		);
		expect(displayName('Alpinestars Jacket - RevZilla', [], 'https://www.revzilla.com/j')).toBe(
			'Alpinestars Jacket'
		);
		expect(
			displayName(
				'Amazon.com: Alpine MotoSafe Tour Earplugs',
				[],
				'https://www.amazon.com/dp/B06Y2BQ15R'
			)
		).toBe('Alpine MotoSafe Tour Earplugs');
		// Another store's name, or no link at all, leaves the typed name alone.
		expect(displayName('Rug | Wayfair', [], 'https://www.target.com/p/x')).toBe('Rug | Wayfair');
		expect(displayName('Spider-Man poster', [], null)).toBe('Spider-Man poster');
	});

	it('never strips a typed name down to nothing', () => {
		expect(displayName('Wayfair', [], 'https://www.wayfair.com/rug')).toBe('Wayfair');
	});
});

describe('shared page titles', () => {
	const amazon = 'https://www.amazon.com/dp/B000000000';

	it('drops the "Deal:" badge and keeps the part before " | " of a long listing title', () => {
		expect(
			displayName(
				'Deal: BAGSMART Makeup Bag Travel Toiletry Bag, Zipper Pouch, Burgundy Red | Wide-open, Puffy Padded, Travel Essentials',
				[],
				amazon
			)
		).toBe('BAGSMART Makeup Bag Travel Toiletry Bag, Zipper Pouch, Burgundy Red');
		expect(displayName('Deal: Hover Soccer Ball', [], amazon)).toBe('Hover Soccer Ball');
	});

	it('leaves a short name with a " | " alone', () => {
		expect(displayName('Mugs | set of 4', [], null)).toBe('Mugs | set of 4');
	});

	it('a long Amazon share name with its link label comes out short', () => {
		const p = parseTask(
			task(
				'Deal: Martha Stewart Ryder Mesh Metal Magazine File Holder, Gold | Lead Free Steel Mesh, Powder Coated Gold Finish [Amazon.com](https://a.co/d/abc)'
			)
		);
		expect(displayName(p.name, [], p.productUrl)).toBe(
			'Martha Stewart Ryder Mesh Metal Magazine File Holder, Gold'
		);
	});
});
