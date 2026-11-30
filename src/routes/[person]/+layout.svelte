<script lang="ts">
	import { page } from '$app/state';
	import ItemCard from '#lib/components/ItemCard.svelte';
	import { categoryLabel, giftIdeas, listUrl } from '#lib/format';
	import { listName, listTitle } from '#lib/people';
	let { data, children } = $props();

	const sheetOpen = $derived(Boolean(page.params.item));

	const withParam = (key: string, value: string | null) =>
		listUrl(data.base, data.person.slug, data.search, key, value);
	const boughtCount = $derived(data.total - data.available);
	const narrowed = $derived(
		Boolean(data.filters.category || data.filters.band || data.filters.occasion)
	);
	/** The list with filters cleared, keeping the "show bought" choice. */
	const clearHref = $derived(
		`${data.base}/${data.person.slug}${data.filters.availableOnly ? '' : '?all=1'}`
	);
	function submitOnChange(e: Event) {
		(e.currentTarget as HTMLSelectElement).form?.requestSubmit();
	}
</script>

<svelte:head>
	<title>{listTitle(data.person)} · Kutner family wishlist</title>
</svelte:head>

<main
	class="page list-page"
	class:under-sheet={sheetOpen}
	aria-hidden={sheetOpen ? 'true' : undefined}
>
	<header class="top">
		<div>
			<a class="back" href="{data.base}/">‹ Everyone’s lists</a>
			<h1 class="title">{listTitle(data.person)}</h1>
			<p class="sub">
				{#if data.total === 0}
					Nothing here yet
				{:else if data.available === 0}
					Everything here has been bought
				{:else}
					{giftIdeas(data.available)} still available
				{/if}
			</p>
		</div>
	</header>

	{#if data.total > 0}
		<form
			class="filters"
			method="get"
			action="{data.base}/{data.person.slug}"
			data-sveltekit-noscroll
		>
			{#if !data.filters.availableOnly}<input type="hidden" name="all" value="1" />{/if}
			<div class="chips" role="group" aria-label="Narrow the list">
				<label class="chip select" class:on={!!data.filters.band}>
					<span class="visually-hidden">Price</span>
					<select name="price" onchange={submitOnChange}>
						<option value="">Any price</option>
						{#each data.bands as b (b.key)}
							<option value={b.key} selected={data.filters.band === b.key}>{b.label}</option>
						{/each}
					</select>
				</label>
				{#if data.categories.length > 1 || data.filters.category}
					<label class="chip select" class:on={!!data.filters.category}>
						<span class="visually-hidden">Type of gift</span>
						<select name="cat" onchange={submitOnChange}>
							<option value="">All types</option>
							{#each data.categories as c (c)}
								<option value={c} selected={data.filters.category === c}>{categoryLabel(c)}</option>
							{/each}
						</select>
					</label>
				{/if}
				{#if data.occasions.length > 0 || data.filters.occasion}
					<label class="chip select" class:on={!!data.filters.occasion}>
						<span class="visually-hidden">Occasion</span>
						<select name="occasion" onchange={submitOnChange}>
							<option value="">Any occasion</option>
							<option value="birthday" selected={data.filters.occasion === 'birthday'}
								>Birthday</option
							>
							<option value="holidays" selected={data.filters.occasion === 'holidays'}
								>Holidays</option
							>
						</select>
					</label>
				{/if}
				<label class="chip select sort">
					<span class="visually-hidden">Sort by</span>
					<select name="sort" onchange={submitOnChange}>
						<option value="desire" selected={data.filters.sort === 'desire'}
							>Most wanted first</option
						>
						<option value="price" selected={data.filters.sort === 'price'}
							>Lowest price first</option
						>
						<option value="newest" selected={data.filters.sort === 'newest'}>Newest first</option>
					</select>
				</label>
				<noscript><button class="btn ghost apply" type="submit">Apply</button></noscript>
			</div>
			{#if narrowed}
				<p class="narrowed">
					Showing {data.items.length} of {data.filters.availableOnly ? data.available : data.total}
					· <a href={clearHref} data-sveltekit-noscroll>Show everything</a>
				</p>
			{/if}
		</form>
	{/if}

	{#if data.items.length === 0}
		<p class="empty">
			{#if data.total === 0}
				No wishes on {listName(data.person)} yet. Check back soon!
			{:else if narrowed}
				Nothing matches that.
				<a href={clearHref} data-sveltekit-noscroll>Show everything</a>
			{:else}
				Everything on this list has been bought. Thank you!
			{/if}
		</p>
	{:else if data.groups}
		{#each data.groups as group (group.key ?? '')}
			<section class="group">
				<h2 class="group-hd">
					<span class="group-name"
						>{group.key === null ? 'Everything else' : categoryLabel(group.key)}</span
					>
				</h2>
				<div class="items">
					{#each group.items as item (item.id)}
						<ItemCard
							{item}
							showCategory={group.key === null}
							href="{data.base}/{data.person.slug}/{item.id}{data.search}"
						/>
					{/each}
				</div>
			</section>
		{/each}
	{:else}
		<div class="items">
			{#each data.items as item (item.id)}
				<ItemCard
					{item}
					showCategory={!data.filters.category}
					href="{data.base}/{data.person.slug}/{item.id}{data.search}"
				/>
			{/each}
		</div>
	{/if}

	{#if boughtCount > 0}
		<p class="bought-toggle">
			{#if data.filters.availableOnly}
				{boughtCount}
				{boughtCount === 1 ? 'gift has' : 'gifts have'} already been bought.
				<a href={withParam('all', '1')} data-sveltekit-noscroll
					>Show {boughtCount === 1 ? 'it' : 'them'}</a
				>
			{:else}
				Gifts already bought are shown crossed out.
				<a href={withParam('all', null)} data-sveltekit-noscroll>Hide them</a>
			{/if}
		</p>
	{/if}
</main>

{@render children()}

<style>
	.filters {
		margin: 0 0 12px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.chip {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		min-height: 42px;
		border-radius: 999px;
		border: 1px solid var(--line);
		font-size: 15px;
		font-weight: 500;
		color: var(--ink);
		background: var(--surface);
		white-space: nowrap;
		cursor: pointer;
	}
	.chip.on {
		background: var(--ink);
		color: #fff;
		border-color: var(--ink);
	}
	.chip.sort {
		margin-left: auto;
	}
	.chip select {
		appearance: none;
		-webkit-appearance: none;
		background: transparent;
		border: 0;
		min-height: 40px;
		padding: 8px 30px 8px 14px;
		/* 16px stops iOS zooming the page when the picker opens. */
		font-size: 16px;
		font-weight: 500;
		color: inherit;
		cursor: pointer;
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0h10L5 6z' fill='%236d6052'/%3E%3C/svg%3E");
		background-repeat: no-repeat;
		background-position: right 12px center;
		border-radius: 999px;
	}
	.chip.on select {
		background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='10' height='6'%3E%3Cpath d='M0 0h10L5 6z' fill='%23ffffff'/%3E%3C/svg%3E");
	}
	.chip select option {
		color: var(--ink);
		background: var(--surface);
	}
	.narrowed {
		margin: 10px 2px 0;
		font-size: 14px;
		color: var(--ink-2);
	}
	.apply {
		width: auto;
	}
	.items {
		display: grid;
		gap: 12px;
	}
	.group + .group {
		margin-top: 24px;
	}
	.group-hd {
		margin: 0 0 8px;
		padding: 0 4px;
		font-family: var(--serif);
		font-weight: 600;
		font-size: 19px;
		line-height: 1.2;
		color: var(--ink-2);
	}
	.group-name {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.empty {
		background: var(--surface);
		border-radius: var(--radius);
		padding: 28px 16px;
		text-align: center;
		color: var(--ink-2);
	}
	.bought-toggle {
		text-align: center;
		font-size: 14px;
		color: var(--ink-2);
		margin: 24px 0 0;
	}
	.bought-toggle a,
	.narrowed a,
	.empty a {
		display: inline-block;
		padding: 6px 2px;
		font-weight: 600;
	}
	@media (max-width: 480px) {
		.chip.sort {
			margin-left: 0;
		}
	}
	@media (min-width: 900px) {
		.items {
			grid-template-columns: 1fr 1fr;
		}
	}
	/* Without JS the sheet renders as a full page; hide the list under it. */
	:global(html:not(.js)) .list-page.under-sheet {
		display: none;
	}
</style>
