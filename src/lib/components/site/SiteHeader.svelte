<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Logo from '#lib/components/ui/Logo.svelte';
	import LogoLine from '#lib/components/ui/LogoLine.svelte';
	import Menu from '@lucide/svelte/icons/menu';
	import X from '@lucide/svelte/icons/x';
	import { Button } from '@ui-sdk/svelte/button';

	interface Props {
		/** The person signed in, or null: only the items of the menu change with it. */
		user: { id: string } | null;
	}

	let { user }: Props = $props();

	// The notebook view: notes, folders, search, the recycle bin and shared folders.
	const inNotes = $derived(page.route.id?.startsWith('/(notebook)/') ?? false);
	const inSettings = $derived(page.url.pathname.startsWith(resolve('/settings')));
	const inPricing = $derived(page.url.pathname === resolve('/precos'));
	// The setup wizard offers no way out of it, and the sign-in page no link to itself.
	const inSetup = $derived(page.url.pathname.startsWith(resolve('/setup')));
	const inLogin = $derived(page.url.pathname.startsWith(resolve('/login')));

	// On a phone everything but the first item sits in a menu, so the header keeps one line. The
	// language switch is in the footer.
	const hasMenu = $derived(!!user || !inSetup);
	let menuOpen = $state(false);
	let menuButton = $state<HTMLElement>();
	let menuPanel = $state<HTMLElement>();

	afterNavigate(() => {
		menuOpen = false;
	});

	function onKeydown(event: KeyboardEvent) {
		if (event.key !== 'Escape' || !menuOpen) return;
		menuOpen = false;
		menuButton?.focus();
	}

	function onClick(event: MouseEvent) {
		if (!menuOpen) return;
		// The path, since the button swaps its icon on the same click and the target leaves the page.
		const path = event.composedPath();
		if ((menuPanel && path.includes(menuPanel)) || (menuButton && path.includes(menuButton))) {
			return;
		}
		menuOpen = false;
	}

	/** A menu item's look without its display, for items that are hidden on a phone. */
	const navLinkLook =
		'min-h-11 items-center rounded-control px-3 text-button font-semibold hover:bg-wash sm:min-h-10';
	const navLink = `inline-flex ${navLinkLook}`;
</script>

<svelte:window onkeydown={onKeydown} onclick={onClick} />

<!-- The current section's marker, behind the label: one element, so it slides between items. -->
{#snippet marker(current: boolean)}
	{#if current}
		<span
			aria-hidden="true"
			class="nav-marker absolute inset-0 -z-10 rounded-control bg-selection"
			data-testid="nav-marker"
		></span>
	{/if}
{/snippet}

<!--
	One header for every page, signed in or not: the same row, the same width as the content
	(max-w-7xl with the page's padding) and the logo line under it. Only the items change.
-->
<header class="bg-paper print:hidden" data-testid="site-header">
	<!-- The phone menu opens under this row, over the logo line. -->
	<div
		class="relative mx-auto flex w-full max-w-7xl flex-wrap items-center justify-between gap-x-4 gap-y-3 px-4 py-3 sm:gap-x-6 sm:px-8"
		data-testid="site-header-row"
	>
		<a
			href={resolve('/')}
			class="inline-flex min-h-11 items-center rounded-control"
			aria-label={m.nav_home({ app: PUBLIC_APP_NAME })}
		>
			<Logo />
		</a>
		<nav aria-label={m.nav_main()} class="flex items-center gap-1 sm:gap-3">
			{#if user}
				<a
					href={resolve('/(notebook)/notes')}
					aria-current={inNotes ? 'page' : undefined}
					class={[navLink, 'relative isolate']}
				>
					{@render marker(inNotes)}
					{m.nav_notes()}
				</a>
				<div class="hidden items-center gap-3 sm:flex">
					<a
						href={resolve('/settings/connections')}
						aria-current={inSettings ? 'page' : undefined}
						class={[navLink, 'relative isolate']}
					>
						{@render marker(inSettings)}
						{m.nav_settings()}
					</a>
					<form method="POST" action={resolve('/logout')} use:enhance>
						<Button type="submit" data-variant="ghost">{m.nav_sign_out()}</Button>
					</form>
				</div>
			{:else}
				{#if !inSetup}
					<a
						href={resolve('/precos')}
						aria-current={inPricing ? 'page' : undefined}
						class={[navLinkLook, 'hidden sm:inline-flex']}
					>
						{m.site_link_pricing()}
					</a>
					{#if !inLogin}
						<Button data-variant="secondary">
							{#snippet render({ props })}
								<a {...props} type={undefined} href={resolve('/login')}>{m.nav_sign_in()}</a>
							{/snippet}
						</Button>
					{/if}
				{/if}
			{/if}
			<!-- The setup wizard signed out has nothing for the menu. -->
			{#if hasMenu}
				<Button
					{@attach (node: HTMLElement) => {
						menuButton = node;
					}}
					data-variant="secondary"
					data-size="icon"
					class={['sm:hidden', menuOpen && 'bg-selection']}
					aria-label={m.nav_menu()}
					aria-expanded={menuOpen}
					aria-controls="site-menu"
					data-testid="site-menu-button"
					onclick={() => (menuOpen = !menuOpen)}
				>
					{#if menuOpen}
						<X aria-hidden="true" class="size-5" />
					{:else}
						<Menu aria-hidden="true" class="size-5" />
					{/if}
				</Button>
			{/if}
			{#if hasMenu && menuOpen}
				<div
					bind:this={menuPanel}
					id="site-menu"
					class="absolute top-full right-4 z-50 mt-2 flex w-64 flex-col gap-1 rounded-card border border-line bg-surface p-2 shadow-card sm:hidden"
				>
					{#if user}
						<a
							href={resolve('/settings/connections')}
							aria-current={inSettings ? 'page' : undefined}
							class={[navLink, inSettings && 'bg-selection']}
						>
							{m.nav_settings()}
						</a>
						<form method="POST" action={resolve('/logout')} use:enhance>
							<Button type="submit" data-variant="ghost" class="w-full justify-start">
								{m.nav_sign_out()}
							</Button>
						</form>
					{:else}
						<a
							href={resolve('/precos')}
							aria-current={inPricing ? 'page' : undefined}
							class={[navLink, inPricing && 'bg-selection']}
						>
							{m.site_link_pricing()}
						</a>
					{/if}
				</div>
			{/if}
		</nav>
	</div>
	<!-- Outside <main>, so it stays still while the page changes. -->
	<LogoLine />
</header>
