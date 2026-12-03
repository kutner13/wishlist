<script lang="ts">
	import { enhance } from '$app/forms';
	import { goto } from '$app/navigation';
	import { categoryLabel, formatPrice, hostName, noteDate, textParts, timeAgo } from '#lib/format';
	import { listName } from '#lib/people';
	import { onMount } from 'svelte';

	let { data, form } = $props();
	const item = $derived(data.item);
	const listHref = $derived(`${data.base}/${data.person.slug}${data.search}`);
	const partial = $derived(item.qty > 1 && item.purchasedCount > 0 && !item.purchased);
	const canUndo = $derived(item.purchasedCount > 0);
	const needsConfirm = $derived(form?.action === 'undo' && form?.needsConfirm === true);
	const justMarked = $derived(form?.action === 'purchase' && form?.ok === true);
	const remaining = $derived(Math.max(0, item.qty - item.purchasedCount));
	/** Where each "where to buy" row leads: its own link, or the product page it was read from. */
	const offerHref = (o: { url: string | null; source: string }) =>
		o.url ?? (o.source === 'page' ? item.productUrl : null);
	/** The product link gets its own button only when no row above already goes there. */
	const showProductLink = $derived(
		Boolean(item.productUrl) && !item.offers.some((o) => offerHref(o) === item.productUrl)
	);
	let busy = $state(false);
	let sheet = $state<HTMLElement | null>(null);
	let thanks = $state<HTMLElement | null>(null);
	// The confirmation sits below the store list; bring it into view once it appears.
	$effect(() => {
		thanks?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	});

	function close() {
		goto(listHref, { reset: false });
	}
	function onKey(e: KeyboardEvent) {
		if (e.key === 'Escape') close();
	}
	onMount(() => {
		sheet?.focus();
		const prev = document.body.style.overflow;
		document.body.style.overflow = 'hidden';
		return () => {
			document.body.style.overflow = prev;
		};
	});
</script>

<svelte:head>
	<title>{item.name} · {data.person.name} · Kutner family wishlist</title>
</svelte:head>

<svelte:window onkeydown={onKey} />

<div class="scrim-wrap">
	<a
		class="scrim"
		href={listHref}
		aria-label="Close"
		data-sveltekit-noscroll
		onclick={(e) => {
			e.preventDefault();
			close();
		}}
	></a>
	<div
		class="sheet"
		role="dialog"
		aria-modal="true"
		aria-labelledby="item-title"
		tabindex="-1"
		bind:this={sheet}
	>
		<div class="bar">
			<a
				class="close-link"
				href={listHref}
				data-sveltekit-noscroll
				onclick={(e) => {
					e.preventDefault();
					close();
				}}>‹ Back to {listName(data.person)}</a
			>
			<button class="x" type="button" aria-label="Close" onclick={close}>
				<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg>
			</button>
		</div>

		<div class="pic hero" class:empty={!item.imageUrl}>
			{#if item.imageUrl}
				<img src={item.imageUrl} alt="" />
			{:else}
				<svg aria-hidden="true"><use href="#i-gift" /></svg>
			{/if}
		</div>

		<h2 id="item-title" class="name">{item.name}</h2>
		<div class="line">
			{#if item.purchased}
				<span class="pill bought">Already bought</span>
			{:else if partial}
				<span class="pill partial">{item.purchasedCount} of {item.qty} bought</span>
			{/if}
			{#if item.desireLabel}<span class="want d{item.desire}">{item.desireLabel}</span>{/if}
			{#each item.categories as c (c)}<span class="cat">{categoryLabel(c)}</span>{/each}
		</div>

		{#snippet rich(text: string)}
			{#each textParts(text) as part, i (i)}{#if part.href}<a
						href={part.href}
						target="_blank"
						rel="noopener noreferrer nofollow">{part.text}</a
					>{:else}{part.text}{/if}{/each}
		{/snippet}
		{#if item.notes}
			<p class="notes">{@render rich(item.notes)}</p>
		{/if}
		{#each item.comments as c (c.id)}
			<div class="comment">
				<p>{@render rich(c.content)}</p>
				<span>Added {noteDate(c.postedAt)}</span>
			</div>
		{/each}
		{#if item.size || item.color || item.qty > 1}
			<p class="details">
				{#if item.size}<span><b>Size</b> {item.size}</span>{/if}
				{#if item.color}<span><b>Color</b> {item.color}</span>{/if}
				{#if item.qty > 1}<span><b>Would like</b> {item.qty}</span>{/if}
			</p>
		{/if}

		<div class="offers">
			<div class="hd">Where to buy</div>
			{#if item.offers.length === 0}
				<div class="offer none">
					{#if item.aboutPriceCents !== null}
						Should be about <b>{formatPrice(item.aboutPriceCents)}</b>.
					{/if}
					{#if item.productUrl}
						We haven’t found a price yet – the link below has the exact one.
					{:else}
						No link for this one yet – searching for it by name should find it.
					{/if}
				</div>
			{/if}
			{#each item.offers as o (o.id)}
				{@const href = offerHref(o)}
				<svelte:element
					this={href ? 'a' : 'div'}
					class="offer"
					class:best={o.isBest}
					href={href ?? undefined}
					target={href ? '_blank' : undefined}
					rel={href ? 'noopener noreferrer nofollow' : undefined}
				>
					<div class="store">
						{o.store}
						{#if o.isBest && item.offers.length > 1}<span class="tag">Best price</span>{/if}
					</div>
					<div class="p">
						{#if o.priceCents !== null}{formatPrice(o.priceCents, o.currency)}{/if}
						{#if href}<span class="go" aria-hidden="true">›</span>{/if}
					</div>
					<div class="when">
						{href ? 'Tap to open the store · price' : 'Price'} checked {timeAgo(o.fetchedAt)}
					</div>
				</svelte:element>
			{/each}
		</div>

		{#if showProductLink && item.productUrl}
			<a
				class="btn ghost product"
				href={item.productUrl}
				target="_blank"
				rel="noopener noreferrer nofollow">See the exact one at {hostName(item.productUrl)} ↗</a
			>
		{/if}
		{#if item.enrichedAt && item.productUrl}
			<p class="fine">We found this link automatically – check it matches the description.</p>
		{/if}

		{#if justMarked}
			<div class="thanks" role="status" bind:this={thanks}>
				<div class="tick" aria-hidden="true">
					<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>
				</div>
				<div>
					<b>Thank you!</b>
					{#if item.purchased}
						It’s marked as bought, so nobody else will get the same thing.
					{:else}
						Got it – {remaining} more still wanted.
					{/if}
				</div>
			</div>
		{:else if item.purchased}
			<div class="taken" role="status">
				<b>Someone already has this one covered.</b>
				There’s plenty more on {listName(data.person)}.
			</div>
		{/if}

		{#if !item.purchased}
			<form
				method="post"
				action="?/purchase"
				use:enhance={() => {
					busy = true;
					return async ({ update }) => {
						await update();
						busy = false;
					};
				}}
			>
				<button class="btn buy" type="submit" disabled={busy}>
					{#if busy}Saving…{:else if partial}I bought another one{:else}I bought this{/if}
				</button>
			</form>
			{#if form?.action === 'purchase' && form?.ok === false}
				<p class="fine warn">Someone else just marked this one as bought.</p>
			{:else if !justMarked}
				<p class="fine">
					Tap after you’ve bought it, so nobody else gets the same thing. No sign-in, and no one
					sees who bought it.
				</p>
			{/if}
		{:else}
			<a
				class="btn"
				class:quiet={!justMarked}
				href={listHref}
				data-sveltekit-noscroll
				onclick={(e) => {
					e.preventDefault();
					close();
				}}>Back to {listName(data.person)}</a
			>
		{/if}

		{#if canUndo}
			<div class="undo">
				{#if needsConfirm}
					<form method="post" action="?/undo" use:enhance class="confirm">
						<input type="hidden" name="confirm" value="1" />
						<p>
							Someone else marked this as bought. Only undo it if you’re sure it wasn’t actually
							bought.
						</p>
						<button class="btn ghost" type="submit">Yes, put it back on the list</button>
						<a
							href="{data.base}/{data.person.slug}/{item.id}{data.search}"
							class="cancel"
							data-sveltekit-noscroll>Leave it as bought</a
						>
					</form>
				{:else}
					<form method="post" action="?/undo" use:enhance>
						{#if justMarked || data.ownMark}
							Tapped by mistake?
						{:else}
							Marked as bought {timeAgo(data.lastMarkedAt)}. A mistake?
						{/if}
						<button class="linkbtn" type="submit">Undo</button>
					</form>
				{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	/* Plain page without JS; bottom sheet over the list with JS. */
	.sheet {
		background: var(--surface);
		border-radius: var(--radius);
		padding: 0 var(--gutter) 20px;
		max-width: 720px;
		margin: 16px auto 32px;
		box-shadow: var(--shadow);
		outline: none;
	}
	.scrim,
	.x {
		display: none;
	}
	/* Stays in view while the sheet scrolls, so the way out is always visible. */
	.bar {
		position: sticky;
		top: 0;
		z-index: 2;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		margin: 0 calc(-1 * var(--gutter)) 4px;
		padding: 8px 10px 8px var(--gutter);
		min-height: 60px;
		background: var(--surface);
	}
	:global(html.js) .scrim-wrap {
		position: fixed;
		inset: 0;
		z-index: 20;
		display: flex;
		align-items: flex-end;
		justify-content: center;
	}
	:global(html.js) .scrim {
		display: block;
		position: absolute;
		inset: 0;
		background: rgba(43, 37, 32, 0.45);
		animation: fade 0.15s ease-out;
	}
	:global(html.js) .sheet {
		position: relative;
		margin: 0;
		width: 100%;
		max-height: 92dvh;
		overflow-y: auto;
		border-radius: 22px 22px 0 0;
		box-shadow: 0 -8px 30px rgba(43, 37, 32, 0.25);
		animation: rise 0.2s ease-out;
		padding-bottom: max(20px, env(safe-area-inset-bottom));
	}
	:global(html.js) .x {
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		border: 0;
		background: var(--surface-2);
		color: var(--ink);
		cursor: pointer;
		flex: 0 0 auto;
	}
	:global(html.js) .x:hover {
		background: var(--line);
	}
	.x svg {
		width: 20px;
		height: 20px;
		fill: none;
		stroke: currentColor;
		stroke-width: 2.5;
		stroke-linecap: round;
	}
	@media (min-width: 720px) {
		:global(html.js) .scrim-wrap {
			align-items: center;
		}
		:global(html.js) .sheet {
			max-width: 560px;
			border-radius: var(--radius);
			max-height: 90dvh;
		}
	}
	@keyframes rise {
		from {
			transform: translateY(24px);
			opacity: 0.6;
		}
	}
	@keyframes fade {
		from {
			opacity: 0;
		}
	}
	@keyframes pop {
		from {
			transform: scale(0.4);
			opacity: 0;
		}
		60% {
			transform: scale(1.15);
		}
	}
	.close-link {
		display: inline-block;
		font-size: 15px;
		font-weight: 500;
		color: var(--ink-2);
		text-decoration: none;
		padding: 10px 8px 10px 0;
	}
	.hero {
		height: 220px;
		border-radius: 14px;
	}
	/* No photo yet: keep the placeholder small so the details and button stay in view. */
	.hero.empty {
		height: 88px;
	}
	.name {
		font-family: var(--serif);
		font-weight: 600;
		font-size: 26px;
		line-height: 1.15;
		letter-spacing: -0.01em;
		margin: 14px 0 8px;
		overflow-wrap: anywhere;
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 4;
		line-clamp: 4;
		overflow: hidden;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 6px;
		flex-wrap: wrap;
		margin: 4px 0;
	}
	.notes {
		font-size: 16px;
		color: var(--ink);
		margin: 10px 0;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.notes a,
	.comment a {
		font-weight: 600;
	}
	.comment {
		border-left: 3px solid var(--line);
		padding: 2px 0 2px 12px;
		margin: 10px 0;
	}
	.comment p {
		margin: 0;
		font-size: 16px;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
	.comment span {
		font-size: 13px;
		color: var(--ink-3);
	}
	.details {
		display: flex;
		gap: 6px 16px;
		flex-wrap: wrap;
		font-size: 15px;
		color: var(--ink-2);
		margin: 6px 0;
	}
	.details b {
		color: var(--ink);
		font-weight: 600;
	}
	.offers {
		border: 1px solid var(--line);
		border-radius: var(--radius-sm);
		margin: 16px 0 12px;
		overflow: hidden;
	}
	.offers .hd {
		font-size: 14px;
		font-weight: 700;
		padding: 10px 14px;
		background: var(--surface-2);
		border-bottom: 1px solid var(--line);
	}
	.offer {
		display: grid;
		grid-template-columns: minmax(0, 1fr) auto;
		gap: 2px 10px;
		padding: 12px 14px;
		min-height: 60px;
		border-top: 1px solid var(--surface-2);
		font-size: 16px;
		align-items: center;
		color: inherit;
		text-decoration: none;
	}
	.offer:first-of-type {
		border-top: 0;
	}
	a.offer:hover {
		background: var(--surface-2);
	}
	.offer.none {
		display: block;
		font-size: 15px;
		color: var(--ink-2);
	}
	.offer.none b {
		color: var(--ink);
	}
	.offer .store {
		font-weight: 600;
		grid-column: 1;
		grid-row: 1;
		overflow-wrap: anywhere;
	}
	a.offer .store {
		color: var(--accent-deep);
	}
	.offer .when {
		font-size: 13px;
		color: var(--ink-3);
		grid-column: 1;
		grid-row: 2;
	}
	.offer .p {
		font-family: var(--serif);
		font-weight: 600;
		font-size: 20px;
		grid-column: 2;
		grid-row: 1 / span 2;
		text-align: right;
		white-space: nowrap;
	}
	.offer .go {
		font-family: var(--sans);
		font-weight: 400;
		font-size: 22px;
		color: var(--accent-deep);
		margin-left: 6px;
	}
	.offer.best,
	a.offer.best:hover {
		background: var(--green-soft);
	}
	.tag {
		font-size: 12px;
		font-weight: 600;
		background: var(--green);
		color: #fff;
		border-radius: 5px;
		padding: 2px 7px;
		margin-left: 6px;
		vertical-align: middle;
		white-space: nowrap;
	}
	.product {
		margin-bottom: 8px;
		overflow-wrap: anywhere;
	}
	.fine {
		font-size: 13px;
		color: var(--ink-2);
		text-align: center;
		margin: 10px 4px 0;
	}
	.fine.warn {
		color: var(--danger);
		font-weight: 600;
	}
	.buy {
		margin-top: 16px;
		font-size: 18px;
		padding: 18px;
	}
	.thanks,
	.taken {
		display: flex;
		align-items: center;
		gap: 12px;
		border-radius: var(--radius-sm);
		padding: 14px;
		margin: 16px 0 12px;
		font-size: 15px;
	}
	.thanks {
		background: var(--green-soft);
		color: #1f4a30;
	}
	.taken {
		display: block;
		background: var(--surface-2);
		color: var(--ink-2);
	}
	.thanks b,
	.taken b {
		display: block;
		font-size: 17px;
		color: var(--ink);
	}
	.tick {
		flex: 0 0 auto;
		width: 44px;
		height: 44px;
		border-radius: 50%;
		background: var(--green);
		display: grid;
		place-items: center;
		animation: pop 0.35s ease-out;
	}
	.tick svg {
		width: 24px;
		height: 24px;
		fill: none;
		stroke: #fff;
		stroke-width: 3;
		stroke-linecap: round;
		stroke-linejoin: round;
	}
	.btn.quiet {
		background: var(--surface);
		color: var(--ink);
		border: 1px solid var(--line);
	}
	.btn.quiet:hover {
		background: var(--surface-2);
	}
	.undo {
		text-align: center;
		font-size: 14px;
		margin-top: 12px;
		color: var(--ink-2);
	}
	.undo .linkbtn {
		padding: 8px 4px;
		font-weight: 600;
	}
	.confirm {
		background: var(--amber-soft);
		border-radius: var(--radius-sm);
		padding: 14px;
		display: grid;
		gap: 10px;
	}
	.confirm p {
		margin: 0;
		color: var(--amber-ink);
	}
	.confirm .cancel {
		font-size: 15px;
		padding: 6px;
	}
</style>
