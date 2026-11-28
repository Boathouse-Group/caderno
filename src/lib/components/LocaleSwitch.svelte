<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { getLocale } from '#lib/paraglide/runtime.js';
	import { m } from '#lib/paraglide/messages.js';
	import { languageOptions } from '#lib/locale.ts';

	// Every locale, each named in its own language.
	const options = languageOptions();
	const current = getLocale();
	const chosen = options.find((option) => option.locale === current) ?? options[0];

	const id = $props.id();
	const labelId = `${id}-label`;
	const buttonId = `${id}-button`;

	let details = $state<HTMLDetailsElement>();
	let button = $state<HTMLElement>();

	const back = $derived(`${page.url.pathname}${page.url.search}`);
	const hrefFor = (locale: string) =>
		`${resolve('/locale')}?${new URLSearchParams({ locale, back })}`;

	// The element's own state, since it may have opened before the page hydrated.
	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !details?.open || event.defaultPrevented) return;
		details.open = false;
		button?.focus();
	}

	function onClick(event: MouseEvent) {
		if (!details?.open || event.composedPath().includes(details)) return;
		details.open = false;
	}
</script>

<svelte:window onkeydown={onKeydown} onclick={onClick} />

<!--
	A disclosure of links, so it opens and chooses without scripts: the summary is the button and
	each language is a link to /locale, which stores the choice and comes back to this page.
	Scripts add Escape and a click outside to close it. The list opens upwards, since the switch
	sits at the bottom of the page.
-->
<nav aria-labelledby={labelId} class="flex items-center gap-3" data-testid="locale-switch">
	<span id={labelId} class="text-lg text-ink-soft">{m.nav_language()}</span>
	<details bind:this={details} class="group relative">
		<!-- Named by the label and its own text: "Língua Português". -->
		<summary
			bind:this={button}
			id={buttonId}
			aria-labelledby="{labelId} {buttonId}"
			lang={chosen.lang}
			class="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-control border border-line-strong bg-surface px-4 text-button font-semibold select-none group-open:bg-selection hover:bg-wash sm:min-h-10 [&::-webkit-details-marker]:hidden"
			data-testid="locale-switch-button"
		>
			{chosen.name}
			<ChevronDown
				aria-hidden="true"
				class="size-4 shrink-0 text-navy transition-transform group-open:rotate-180"
			/>
		</summary>
		<ul
			class="absolute bottom-full left-0 z-50 mb-2 flex w-max min-w-full flex-col gap-1 rounded-card border border-line bg-surface p-2 shadow-card sm:right-0 sm:left-auto"
			data-testid="locale-switch-list"
		>
			{#each options as option (option.locale)}
				{@const isCurrent = option.locale === current}
				<li>
					<!-- A full load: /locale is an endpoint, and the new page renders in its language. -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
					<a
						href={hrefFor(option.locale)}
						hreflang={option.lang}
						lang={option.lang}
						aria-current={isCurrent ? 'true' : undefined}
						data-sveltekit-reload
						class={[
							'flex min-h-11 items-center gap-3 rounded-control px-3 text-button font-semibold hover:bg-wash sm:min-h-10',
							isCurrent && 'bg-selection'
						]}
					>
						{option.name}
						{#if isCurrent}
							<Check aria-hidden="true" class="ms-auto size-4 shrink-0 text-navy" />
						{/if}
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</li>
			{/each}
		</ul>
	</details>
</nav>
