// Pure parsing of a Todoist task into wishlist fields (SPEC §3). No I/O.
import {
	LABEL_BOUGHT,
	LABEL_HIDDEN,
	OCCASIONS,
	PROFILE_TASK_PREFIX,
	type Occasion
} from './config';

const URL_RE = /https?:\/\/[^\s<>()"']+/gi;
/** `photo: https://…` in a task's description: the picture to show for the item. */
const PHOTO_RE = /^\s*(?:photo|image)\s*[:=]\s*(https:\/\/\S+)\s*$/i;
const HINT_RE = /^\s*(price|qty|quantity|occasion|enriched|size|colou?r)\s*[:=]\s*(.+?)\s*$/i;
// Todoist stores pasted links as `[title](url)` (the iOS app and the Safari share sheet both
// do this) and bold as `**text**`. The site shows plain text, so these are unwrapped.
const MD_LINK_RE = /\[([^\]\n]*)\]\((https?:\/\/[^\s<>()"']+)\)/gi;
const MD_LINK_LINE_RE = /^\[[^\]\n]*\]\((https?:\/\/[^\s<>()"']+)\)$/i;

/** Markdown links become their title (or the URL if untitled); `**bold**` loses its markers. */
export function plainText(text: string): string {
	return text
		.replace(MD_LINK_RE, (_m, label: string, url: string) => label.trim() || url)
		.replace(/\*\*(.+?)\*\*/g, '$1');
}

/**
 * Words a share sheet puts on a link instead of the product's name: the store's own name or
 * domain ("Amazon.com", "etsy.com", "Wayfair"), "Link", or a bot-check page title.
 */
const GENERIC_LABEL_RE =
	/^(link|amazon link|etsy link|shared link|share|untitled|robot or human\??|robot check|access denied|just a moment\.*|attention required!?.*|page not found|sign in|captcha)$/i;

/** The store's short name for a link: "amazon" for amazon.com and a.co, "wayfair" for wayfair.com. */
function storeKey(url: string | null): string {
	return storeItemName(url)
		.replace(/ item$/, '')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '');
}

/** "Amazon.com", "www.etsy.com", "Wayfair" → "amazon", "etsy", "wayfair". */
function labelKey(label: string): string {
	return label
		.trim()
		.toLowerCase()
		.replace(/^www\./, '')
		.replace(/\.(com|co|net|org|me|to|ca|de|fr|it|es|co\.uk|com\.au)$/, '')
		.replace(/[^\p{L}\p{N}]/gu, '');
}

/** True when a link's label names the store or says nothing, rather than naming a product. */
export function isStoreLabel(label: string, url: string | null): boolean {
	const t = label.replace(/\s+/g, ' ').trim();
	if (!t || GENERIC_LABEL_RE.test(t)) return true;
	const key = labelKey(t);
	if (!key) return true;
	return key === storeKey(url) || key === labelKey(hostnameOf(url ?? ''));
}

/**
 * The task name as text. Like plainText, except a markdown link labelled with only the
 * store's name ("[Amazon.com](https://a.co/d/…)") keeps its URL, so the site treats it as a
 * link and finds a real name for it instead of showing "Amazon.com".
 */
export function nameText(text: string): string {
	return text
		.replace(MD_LINK_RE, (_m, label: string, url: string) =>
			isStoreLabel(label, url) ? url : label.trim()
		)
		.replace(/\*\*(.+?)\*\*/g, '$1');
}

/** True when the line is nothing but one link, bare or as a markdown link. */
function isLinkOnly(line: string): boolean {
	const t = line.trim();
	if (!t) return false;
	if (MD_LINK_LINE_RE.test(t)) return true;
	const urls = extractUrls(t);
	return urls.length === 1 && t.replace(/[.,;:!?)\]]+$/, '') === urls[0];
}

// Query parameters that only track where a click came from; they never pick the product.
const TRACKING_PARAM_RE =
	/^(utm_.*|_ref|ref|ref_|ref_src|psc|smid|tag|th|linkcode|linkid|ascsubtag|camp|creative|creativeasin|gclid|dclid|gbraid|wbraid|fbclid|msclkid|yclid|srsltid|mc_cid|mc_eid|pd_rd_.*|pf_rd_.*|qid|sr|crid|sprefix|keywords|content-id|click_key|click_sum|ga_.*|sts|frs|logging_key|igsh|igshid|si|share_source|share_id|_branch_.*|_ga|_gl|spm)$/i;

/**
 * The link without tracking bits: `?ref=share_ios_native_control`, `utm_…`, Amazon's
 * `/ref=…` path tail and the `#…` fragment go; parameters that pick the product (a size,
 * a variant id) stay. Anything that is not an http(s) URL comes back unchanged.
 */
export function cleanUrl(url: string): string {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return url;
	}
	if (u.protocol !== 'http:' && u.protocol !== 'https:') return url;
	const host = u.hostname.toLowerCase().replace(/^www\./, '');
	if (/(^|\.)amazon\.[a-z.]+$/.test(host)) u.pathname = u.pathname.replace(/\/ref=[^/]*$/i, '');
	for (const key of [...u.searchParams.keys()]) {
		if (TRACKING_PARAM_RE.test(key)) u.searchParams.delete(key);
	}
	u.hash = '';
	return u.toString();
}

/** Every http(s) link inside the text, cleaned with `cleanUrl`. */
export function cleanUrlsIn(text: string): string {
	return text.replace(URL_RE, (m) => {
		const trail = m.match(/[.,;:!?)\]]+$/)?.[0] ?? '';
		return cleanUrl(m.slice(0, m.length - trail.length)) + trail;
	});
}

/**
 * A Todoist name that is a link rather than words (iPhone share sheet: the task name is the
 * bare URL). True when nothing readable is left once links are taken out.
 */
export function isLinkName(name: string): boolean {
	return extractUrls(name).length > 0 && readableRest(name) === '';
}

/** The name with its links taken out, or '' when what is left has no real words. */
function readableRest(name: string): string {
	const rest = name
		.replace(URL_RE, ' ')
		.replace(/\s+/g, ' ')
		.replace(/^[\s\-–—:|,.]+|[\s\-–—:|,.]+$/g, '')
		.trim();
	return (rest.match(/\p{L}/gu) ?? []).length >= 3 ? rest : '';
}

/** Path segments that never name a product. */
const NON_NAME_SEGMENT =
	/^(listing|listings|dp|gp|product|products|p|item|items|ip|d|shop|store|en-us|en|us)$/i;

/**
 * A name read from the link's path: ".../listing/4525714618/fireheart-bookshelf-decor-inspired-by"
 * gives "Fireheart bookshelf decor inspired by". Null when the path has no wordy segment
 * (a short link such as a.co/d/abc123).
 */
export function nameFromSlug(url: string): string | null {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return null;
	}
	let best: string | null = null;
	for (const raw of u.pathname.split('/')) {
		let seg: string;
		try {
			seg = decodeURIComponent(raw);
		} catch {
			seg = raw;
		}
		seg = seg.replace(/\.(html?|php|aspx?)$/i, '');
		if (!seg || NON_NAME_SEGMENT.test(seg) || seg.startsWith('ref=')) continue;
		const words = seg.split(/[-_+\s]+/).filter((w) => /\p{L}/u.test(w));
		// One word could be an id or a section ("listing"); a slug has at least two.
		if (words.length < 2) continue;
		const text = seg
			.split(/[-_+\s]+/)
			.filter(Boolean)
			.join(' ');
		if (!best || text.length > best.length) best = text;
	}
	if (!best) return null;
	const lower = best.toLowerCase();
	const name = lower.charAt(0).toUpperCase() + lower.slice(1);
	return name.length > 80 ? `${name.slice(0, 77).replace(/\s+\S*$/, '')}…` : name;
}

/** "Etsy item", "Amazon item", "Target item": the store's name when nothing better is known. */
export function storeItemName(url: string | null): string {
	if (!url) return 'Wishlist item';
	let host: string;
	try {
		host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
	} catch {
		return 'Wishlist item';
	}
	if (/(^|\.)(amazon\.[a-z.]+|a\.co|amzn\.to|amzn\.com)$/.test(host)) return 'Amazon item';
	if (/(^|\.)(etsy\.com|etsy\.me)$/.test(host)) return 'Etsy item';
	const parts = host.split('.');
	const label = parts.length >= 2 ? parts[parts.length - 2] : parts[0];
	if (!label) return 'Wishlist item';
	return `${label.charAt(0).toUpperCase()}${label.slice(1)} item`;
}

/** Names longer than this that look like a store's page title are cut to their first part. */
const LONG_TITLE = 60;

/**
 * A shared page title made readable: Amazon's "Deal: " badge comes off the front, and a long
 * listing title ("BAGSMART Makeup Bag, Burgundy Red | Wide-open, Puffy Padded, Travel …")
 * keeps only the part before its first " | ". A short name, or one with no " | ", is kept.
 */
function shortPageTitle(name: string): string {
	let out = name.replace(/^deal:\s+/i, (m) => (readableRest(name.slice(m.length)) ? '' : m));
	if (out.length > LONG_TITLE) {
		const head = out.split(' | ')[0].trim();
		if (head !== out && head.length >= 12 && readableRest(head)) out = head;
	}
	return out;
}

/**
 * A long name cut to its first phrase: "Helteko Backseat Car Organizer, Kick Mats Back Seat
 * Protector with …" becomes "Helteko Backseat Car Organizer". Cuts at the first ", ", ": ",
 * " - " or " – " that leaves at least 12 characters; a name with none is kept.
 */
function firstPhrase(name: string): string {
	if (name.length <= LONG_TITLE) return name;
	const re = /,\s|:\s|\s[-–—]\s/g;
	for (const m of name.matchAll(re)) {
		const head = name.slice(0, m.index).trim();
		if (head.length >= 12 && readableRest(head)) return head;
	}
	return name;
}

/** A trusted product title short enough to stand in for a long pasted name. */
function shortTitle(titles: (string | null | undefined)[]): string | null {
	for (const t of titles) {
		const clean = t?.replace(/\s+/g, ' ').trim();
		if (
			clean &&
			clean.length >= 12 &&
			clean.length <= LONG_TITLE &&
			!GENERIC_LABEL_RE.test(clean) &&
			!isLinkName(clean) &&
			extractUrls(clean).length === 0
		)
			return clean;
	}
	return null;
}

/**
 * A typed name, tidied: the store's name comes off, and a name still longer than
 * LONG_TITLE (usually a whole store listing title pasted from a phone) gives way to a short
 * product title we have, or else to its own first phrase.
 */
function tidyTypedName(name: string, url: string | null, titles: (string | null | undefined)[]) {
	const out = withoutStoreName(name, url);
	if (out.length <= LONG_TITLE) return out;
	return shortTitle(titles) ?? firstPhrase(out);
}

/**
 * A page title's store name taken off: "Rug | Wayfair", "Jacket - RevZilla" and
 * "Amazon.com: Earplugs" become "Rug", "Jacket" and "Earplugs". Only the store the item's
 * own link points to is taken off, and only when words are left.
 */
function withoutStoreName(name: string, url: string | null): string {
	let out = shortPageTitle(name);
	if (!url) return out;
	const store = storeKey(url);
	if (!store) return out;
	const suffix = out.match(/^(.*\S)(?:\s*(?:\||-|–|—|:|·)\s*|\s+at\s+)([^|\-–—:·]+)$/i);
	if (suffix && labelKey(suffix[2]) === store && readableRest(suffix[1])) out = suffix[1].trim();
	const prefix = out.match(/^([^|\-–—:·]+?)\s*(?:\||:|–|—|·)\s*(.+)$/);
	if (prefix && labelKey(prefix[1]) === store && readableRest(prefix[2])) out = prefix[2].trim();
	return out;
}

/**
 * What the site shows as an item's name. A name a person typed is kept as it is (links in it
 * are dropped). A name that is only a link becomes, in order: a product title we already
 * have (`titles`, best first), a name read from the link's path, or "Etsy item".
 */
export function displayName(
	name: string,
	titles: (string | null | undefined)[] = [],
	productUrl: string | null = null
): string {
	const plain = name.trim();
	const link = extractUrls(plain)[0] ?? productUrl;
	if (extractUrls(plain).length === 0) return tidyTypedName(plain, link, titles);
	const rest = readableRest(plain);
	if (rest) return tidyTypedName(rest, link, titles);
	for (const t of titles) {
		const clean = t?.replace(/\s+/g, ' ').trim();
		if (clean && !isLinkName(clean) && extractUrls(clean).length === 0) return clean.slice(0, 200);
	}
	return (
		(link && nameFromSlug(link)) ||
		(productUrl && nameFromSlug(productUrl)) ||
		storeItemName(link ?? productUrl)
	);
}

/**
 * The same value for two links to the same product: host without www, path without a
 * trailing slash, and only the query parameters that matter. Amazon links reduce to the
 * product's ASIN, so /gp/product/X/ref=… and /dp/X match.
 */
export function productKey(url: string): string {
	let u: URL;
	try {
		u = new URL(url);
	} catch {
		return url;
	}
	const host = u.hostname.toLowerCase().replace(/^www\./, '');
	if (/(^|\.)amazon\.[a-z.]+$/.test(host)) {
		const m = u.pathname.match(
			/\/(?:dp|gp\/product|gp\/aw\/d|exec\/obidos\/ASIN)\/([A-Z0-9]{10})/i
		);
		if (m) return `amazon:${m[1].toUpperCase()}`;
	}
	const params = [...u.searchParams]
		.filter(([k]) => !TRACKING_PARAM_RE.test(k))
		.sort(([a], [b]) => a.localeCompare(b));
	const query = new URLSearchParams(params).toString();
	return `${host}${u.pathname.replace(/\/+$/, '')}${query ? `?${query}` : ''}`;
}

/** Drops later links to a product already listed, keeping the first spelling. */
function uniqueProducts(urls: string[]): string[] {
	const seen = new Set<string>();
	return urls.filter((url) => {
		const key = productKey(url);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

export interface DescriptionHints {
	aboutPriceCents: number | null;
	qty: number;
	occasion: Occasion;
	enrichedAt: string | null;
	size: string | null;
	color: string | null;
	/** From a `photo: https://…` line: the picture to show instead of the one found. */
	photoUrl: string | null;
	/** Description with hint lines removed. */
	notes: string;
}

/** All http(s) URLs in the text, in order, with trailing punctuation stripped. */
export function extractUrls(text: string): string[] {
	const out: string[] = [];
	for (const m of text.matchAll(URL_RE)) {
		const url = m[0].replace(/[.,;:!?)\]]+$/, '');
		if (!out.includes(url)) out.push(url);
	}
	return out;
}

export function parsePrice(raw: string): number | null {
	const cleaned = raw.replace(/[$,\s]/g, '').replace(/^(usd|us)/i, '');
	const m = cleaned.match(/^(\d+)(?:\.(\d{1,2}))?/);
	if (!m) return null;
	const dollars = Number(m[1]);
	const cents = m[2] ? Number(m[2].padEnd(2, '0')) : 0;
	return dollars * 100 + cents;
}

function parseDate(raw: string): string | null {
	const m = raw.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
	if (!m) return null;
	const [, y, mo, d] = m;
	const iso = `${y}-${mo.padStart(2, '0')}-${d.padStart(2, '0')}`;
	return Number.isNaN(Date.parse(iso)) ? null : iso;
}

/** Parses the lenient `key: value` hint lines out of a description. */
export function parseDescription(description: string): DescriptionHints {
	const hints: DescriptionHints = {
		aboutPriceCents: null,
		qty: 1,
		occasion: 'any',
		enrichedAt: null,
		size: null,
		color: null,
		photoUrl: null,
		notes: ''
	};
	const kept: string[] = [];
	for (const line of (description ?? '').split(/\r?\n/)) {
		const photo = line.match(PHOTO_RE);
		if (photo) {
			hints.photoUrl = photo[1];
			continue;
		}
		const m = line.match(HINT_RE);
		if (!m) {
			kept.push(line);
			continue;
		}
		const key = m[1].toLowerCase();
		const value = m[2];
		let recognised = true;
		if (key === 'price') {
			const cents = parsePrice(value);
			if (cents === null) recognised = false;
			else hints.aboutPriceCents = cents;
		} else if (key === 'qty' || key === 'quantity') {
			const n = parseInt(value, 10);
			if (Number.isNaN(n) || n < 1) recognised = false;
			else hints.qty = Math.min(n, 99);
		} else if (key === 'occasion') {
			const v = value.toLowerCase().replace(/[^a-z]/g, '');
			const match = OCCASIONS.find((o) => o === v || v.startsWith(o.slice(0, 5)));
			if (!match) recognised = false;
			else hints.occasion = match;
		} else if (key === 'enriched') {
			const d = parseDate(value);
			if (!d) recognised = false;
			else hints.enrichedAt = d;
		} else if (key === 'size') {
			hints.size = value;
		} else {
			hints.color = value;
		}
		if (!recognised) kept.push(line);
	}
	hints.notes = kept.join('\n').trim();
	return hints;
}

export interface TodoistTaskLike {
	id: string;
	content: string;
	description: string;
	/** Todoist API priority: 4 = p1 (highest) ... 1 = p4 (none). */
	priority: number;
	labels: string[];
	section_id: string | null;
	added_at?: string | null;
}

export interface ParsedItem {
	todoistTaskId: string;
	name: string;
	notes: string;
	productUrl: string | null;
	/** Extra URLs beyond the first; become manual offers. */
	extraUrls: string[];
	desire: 1 | 2 | 3 | 4;
	aboutPriceCents: number | null;
	qty: number;
	occasion: Occasion;
	enrichedAt: string | null;
	size: string | null;
	color: string | null;
	photoUrl: string | null;
	categories: string[];
	hidden: boolean;
	boughtInTodoist: boolean;
}

/** Todoist API priority 4 (p1) -> desire 1, ... 1 (p4) -> 4. */
export function priorityToDesire(priority: number): 1 | 2 | 3 | 4 {
	const d = 5 - Math.min(4, Math.max(1, Math.round(priority || 1)));
	return d as 1 | 2 | 3 | 4;
}

export function parseTask(task: TodoistTaskLike): ParsedItem {
	const hints = parseDescription(task.description ?? '');
	// A link in the task name (Safari share sheet: "[Page title](url)") counts as the product
	// link, ahead of any in the description.
	// Links to the same product (tracking codes aside) count once.
	// A `photo:` line's link is the picture, not a place to buy.
	const description = (task.description ?? '')
		.split(/\r?\n/)
		.filter((l) => !PHOTO_RE.test(l))
		.join('\n');
	const urls = uniqueProducts([...extractUrls(task.content ?? ''), ...extractUrls(description)]);
	const [productUrl = null, ...extraUrls] = urls.map(cleanUrl);
	// Lines that are only a link leave the notes: every link is already shown as the product
	// link or a "where to buy" entry.
	const notes = hints.notes
		.split('\n')
		.filter((l) => !isLinkOnly(l))
		.map((l) => cleanUrlsIn(plainText(l)))
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
	const labels = (task.labels ?? []).map((l) => l.toLowerCase());
	const name = nameText(task.content ?? '').trim();
	return {
		todoistTaskId: task.id,
		name,
		notes,
		productUrl,
		extraUrls,
		desire: priorityToDesire(task.priority),
		aboutPriceCents: hints.aboutPriceCents,
		qty: hints.qty,
		occasion: hints.occasion,
		enrichedAt: hints.enrichedAt,
		size: hints.size,
		color: hints.color,
		photoUrl: hints.photoUrl,
		categories: labels.filter((l) => l !== LABEL_BOUGHT && l !== LABEL_HIDDEN),
		hidden: labels.includes(LABEL_HIDDEN) || name.toLowerCase().startsWith(PROFILE_TASK_PREFIX),
		boughtInTodoist: labels.includes(LABEL_BOUGHT)
	};
}

export function hostnameOf(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return url;
	}
}
