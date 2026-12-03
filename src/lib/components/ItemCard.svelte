<script lang="ts">
	import { categoryLabel, formatPrice, plainLine } from '#lib/format';
	import type { ItemView } from '#lib/types';
	let {
		item,
		href,
		showCategory = true
	}: { item: ItemView; href: string; showCategory?: boolean } = $props();
	const partial = $derived(item.qty > 1 && item.purchasedCount > 0 && !item.purchased);
	/** First line of the notes (or of the latest comment), as a hint of which one they want. */
	const hint = $derived(plainLine(item.notes || (item.comments.at(-1)?.content ?? '')));
</script>

<a class="card" class:purchased={item.purchased} {href} data-sveltekit-noscroll>
	<div class="pic">
		{#if item.imageUrl}
			<img src={item.imageUrl} alt="" loading="lazy" />
		{:else}
			<svg aria-hidden="true"><use href="#i-gift" /></svg>
		{/if}
	</div>
	<div class="body">
		<h3 class="name" title={item.name}>{item.name}</h3>
		{#if hint}<p class="hint">{hint}</p>{/if}
		<div class="tags">
			{#if item.purchased}
				<span class="pill bought">Already bought</span>
			{:else if partial}
				<span class="pill partial">{item.purchasedCount} of {item.qty} bought</span>
			{/if}
			{#if item.desireLabel}
				<span class="want d{item.desire}">{item.desireLabel}</span>
			{/if}
			{#if showCategory && item.categories.length}
				<span class="cat">{categoryLabel(item.categories[0])}</span>
			{/if}
		</div>
		<div class="foot">
			{#if item.bestOffer && item.bestOffer.priceCents !== null}
				<span class="price">{formatPrice(item.bestOffer.priceCents)}</span>
				<span class="at">at {item.bestOffer.store}</span>
			{:else if item.headlinePriceCents !== null}
				<span class="at">About</span>
				<span class="price">{formatPrice(item.headlinePriceCents)}</span>
			{/if}
			<span class="more" aria-hidden="true">Details ›</span>
		</div>
	</div>
</a>

<style>
	.card {
		display: grid;
		grid-template-columns: 96px minmax(0, 1fr);
		gap: 14px;
		padding: 14px;
		background: var(--surface);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		color: inherit;
		text-decoration: none;
		transition: transform 0.12s ease;
	}
	.card:hover {
		transform: translateY(-1px);
	}
	.card:active {
		transform: scale(0.99);
	}
	.card.purchased {
		opacity: 0.6;
	}
	.card.purchased .name {
		text-decoration: line-through;
		text-decoration-color: var(--ink-3);
	}
	.pic {
		width: 96px;
		height: 96px;
		border-radius: 14px;
	}
	.body {
		display: flex;
		flex-direction: column;
		gap: 6px;
		min-width: 0;
	}
	.name {
		margin: 0;
		font-family: var(--serif);
		font-weight: 600;
		font-size: 20px;
		line-height: 1.15;
		letter-spacing: -0.01em;
		overflow-wrap: anywhere;
		/* Long product names stop at three lines. */
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 3;
		line-clamp: 3;
		overflow: hidden;
	}
	.hint {
		margin: 0;
		font-size: 14px;
		color: var(--ink-2);
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		align-items: center;
	}
	.tags:empty {
		display: none;
	}
	.foot {
		display: flex;
		align-items: baseline;
		gap: 6px;
		margin-top: auto;
		padding-top: 2px;
		font-size: 14px;
		color: var(--ink-2);
	}
	.price {
		font-family: var(--serif);
		font-size: 20px;
		font-weight: 600;
		color: var(--ink);
		white-space: nowrap;
	}
	.at {
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.more {
		margin-left: auto;
		font-size: 14px;
		font-weight: 600;
		color: var(--accent-deep);
		white-space: nowrap;
	}
	@media (max-width: 360px) {
		.card {
			grid-template-columns: 72px minmax(0, 1fr);
		}
		.pic {
			width: 72px;
			height: 72px;
		}
	}
</style>
