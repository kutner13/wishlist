<script lang="ts">
	import { giftIdeas, updatedPhrase } from '#lib/format';
	let { data } = $props();

	// The server renders the phrase; once in the browser it is recomputed every minute so an
	// open tab stays true ("this morning" becomes "yesterday morning" overnight).
	let now = $state<Date | null>(null);
	$effect(() => {
		now = new Date();
		const id = setInterval(() => (now = new Date()), 60_000);
		return () => clearInterval(id);
	});
	const updated = $derived(now ? updatedPhrase(data.lastAddedAt, now) : data.lastUpdated);
</script>

<svelte:head>
	<title>Kutner family wishlist</title>
</svelte:head>

<main class="page">
	<header class="top">
		<div>
			<h1 class="title">Kutner family wishlist</h1>
			<p class="sub">Pick someone to see their gift ideas</p>
		</div>
	</header>

	{#if data.banner}
		<div class="banner" role="note">
			<svg aria-hidden="true"><use href="#i-gift" /></svg>
			<div>
				<b>{data.banner}</b><span
					>Gifts someone has already bought are hidden, so everything you see is still up for grabs.</span
				>
			</div>
		</div>
	{/if}

	<nav class="people" aria-label="People">
		{#each data.people as p (p.id)}
			<a class="person" class:shared={p.shared} href="{data.base}/{p.slug}">
				<div class="pic thumb">
					{#if p.thumbnailUrl}
						<img src={p.thumbnailUrl} alt="" loading="lazy" />
					{:else}
						<svg aria-hidden="true"><use href="#i-gift" /></svg>
					{/if}
				</div>
				<div class="who">
					<div class="name">{p.name}</div>
					{#if p.shared}<div class="for">Gifts for the whole household</div>{/if}
					<div class="count">
						{#if p.total === 0}
							<span class="muted">No wishes yet</span>
						{:else if p.available === 0}
							<span class="muted">All bought – nothing left to get</span>
						{:else}
							<b>{giftIdeas(p.available)}</b>
						{/if}
					</div>
				</div>
				<span class="chev" aria-hidden="true">›</span>
			</a>
		{/each}
	</nav>

	<section class="how" aria-labelledby="how-hd">
		<h2 id="how-hd">How it works</h2>
		<ol>
			<li>
				<span>1</span>
				<p>Pick a person and tap a gift you like.</p>
			</li>
			<li>
				<span>2</span>
				<p>Buy it wherever you like – we list stores and prices.</p>
			</li>
			<li>
				<span>3</span>
				<p>
					Tap <b>I bought this</b> so nobody else gets the same thing. No sign-in, and no one sees who
					bought it.
				</p>
			</li>
		</ol>
	</section>

	{#if updated}
		<footer class="foot">{updated}</footer>
	{/if}
</main>

<style>
	.banner {
		display: flex;
		align-items: center;
		gap: 12px;
		background: var(--accent-soft);
		border-radius: var(--radius-sm);
		padding: 12px 14px;
		margin: 4px 0 16px;
		color: var(--accent-deep);
	}
	.banner svg {
		width: 28px;
		height: 28px;
		flex: 0 0 auto;
	}
	.banner b {
		display: block;
		font-size: 16px;
	}
	.banner span {
		font-size: 14px;
		color: var(--ink-2);
	}
	.people {
		display: grid;
		gap: 12px;
	}
	.person {
		display: flex;
		align-items: center;
		gap: 14px;
		padding: 14px;
		background: var(--surface);
		border-radius: var(--radius);
		box-shadow: var(--shadow);
		color: inherit;
		text-decoration: none;
	}
	.person:hover .name {
		color: var(--accent-deep);
	}
	.person:active {
		transform: scale(0.99);
	}
	.thumb {
		width: 72px;
		height: 72px;
		border-radius: 14px;
	}
	.name {
		font-family: var(--serif);
		font-weight: 600;
		font-size: 24px;
		line-height: 1.1;
	}
	.for {
		font-size: 14px;
		color: var(--ink-2);
		margin-top: 3px;
	}
	.count {
		font-size: 15px;
		color: var(--ink-2);
		margin-top: 4px;
	}
	.count b {
		color: var(--green);
		font-weight: 600;
	}
	.chev {
		margin-left: auto;
		color: var(--accent-deep);
		font-size: 28px;
	}
	.how {
		margin-top: 28px;
		padding: 0 4px;
	}
	.how h2 {
		font-family: var(--serif);
		font-weight: 500;
		font-size: 18px;
		color: var(--ink-2);
		margin: 0 0 10px;
	}
	.how ol {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 10px;
	}
	.how li {
		display: grid;
		grid-template-columns: 28px minmax(0, 1fr);
		column-gap: 10px;
		align-items: start;
		font-size: 15px;
		color: var(--ink-2);
	}
	.how li p {
		margin: 3px 0 0;
	}
	.how li b {
		color: var(--ink);
	}
	.how li span {
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--surface);
		color: var(--accent-deep);
		font-weight: 700;
		font-size: 14px;
		display: grid;
		place-items: center;
	}
	@media (min-width: 640px) {
		.people {
			grid-template-columns: 1fr 1fr;
		}
		.person.shared {
			grid-column: 1 / -1;
		}
	}
</style>
