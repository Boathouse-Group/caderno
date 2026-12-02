<script lang="ts">
	import '@fontsource-variable/fraunces';
	import '@fontsource-variable/dm-sans';
	import './layout.css';
	import { afterNavigate, onNavigate } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import SiteHeader from '#lib/components/site/SiteHeader.svelte';
	import SiteFooter from '#lib/components/site/SiteFooter.svelte';
	import { isPublicRoute } from '#lib/components/site/public-routes.ts';
	import { pageTransition } from '#lib/components/site/page-transition.ts';
	import { live, liveRegionReady } from '#lib/components/ui/live.svelte.ts';
	import { provideNoteArrival } from '#lib/notes/arrival.svelte.ts';
	import { rendersNote } from '#lib/notes/loading.ts';
	import { analytics } from '#lib/posthog/index.ts';
	import { onMount, untrack } from 'svelte';
	import { prefersReducedMotion } from 'svelte/motion';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	onMount(liveRegionReady);

	// PostHog, only with a key: a page view after each navigation, with the browser identified
	// by an opaque id while someone is signed in and a new anonymous id after signing out
	// (decision 0097).
	afterNavigate(() => {
		const id = data.analyticsId;
		void analytics()?.then((module) => module?.pageView(id));
	});

	// A note's text renders in the browser (decision 0150), so a note body is put in place before
	// its HTML. `arrival` keeps what each navigation asked for, the scroll of a history entry or a
	// heading of the address, until that HTML is in the page, and it times the loading state of a
	// note's body from the start of a navigation to a page that renders a note (`rendersNote`:
	// a note, a built-in skill, a version history). Every page with a `NoteBody`
	// finds it, in or outside the notebook view.
	const arrival = provideNoteArrival();
	onNavigate((navigation) => arrival.navigating(navigation));
	afterNavigate((navigation) => arrival.arrived(navigation));
	$effect(() => {
		const on = rendersNote(navigating.to?.route.id);
		untrack(() => arrival.navigationOn(on));
	});

	// The page transition, by the View Transitions API: the styles in layout.css. It starts once
	// the new page's data is in, so it never makes the page wait; with reduced motion, or in a
	// browser without the API, the page swaps at once.
	let running: ViewTransition | undefined;

	onNavigate((navigation) => {
		const kind = pageTransition(navigation.from, navigation.to);
		if (!kind || prefersReducedMotion.current) return;
		if (typeof document.startViewTransition !== 'function') return;
		const root = document.documentElement;
		root.dataset.pageTransition = kind;
		return new Promise<void>((ready) => {
			const transition = document.startViewTransition(async () => {
				ready();
				// A navigation cancelled or failed still shows what is on screen.
				await navigation.complete.catch(() => undefined);
			});
			running = transition;
			// Skipped (another navigation, a hidden tab), the page has still changed.
			transition.ready.catch(() => undefined);
			const done = () => {
				ready();
				if (running !== transition) return;
				running = undefined;
				delete root.dataset.pageTransition;
			};
			transition.finished.then(done, done);
		});
	});
</script>

<svelte:head>
	<link rel="icon" href="/favicon.svg" sizes="any" type="image/svg+xml" />
	<link rel="icon" href="/favicon-48.png" sizes="48x48" type="image/png" />
	<link rel="icon" href="/icon-192.png" sizes="192x192" type="image/png" />
	<link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" type="image/x-icon" />
	<link rel="apple-touch-icon" href="/apple-touch-icon.png" />
	<link rel="manifest" href="/manifest.webmanifest" />
	<title>{PUBLIC_APP_NAME}</title>
	<meta name="theme-color" content="#FFFFFF" />
</svelte:head>

<div class="flex min-h-dvh flex-col">
	<a
		href="#main"
		class="sr-only rounded-control bg-surface text-button font-semibold shadow-card focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-60 focus:border focus:border-line focus:px-4 focus:py-2.5"
		data-testid="skip-link"
	>
		{m.nav_skip()}
	</a>
	<SiteHeader user={data.user} />

	<main id="main" tabindex="-1" class="flex flex-1 flex-col focus:outline-none">
		{@render children()}
	</main>

	<SiteFooter
		variant={isPublicRoute(page.route.id) ? 'full' : 'short'}
		word={page.route.id === '/'}
		hosted={data.hosted}
	/>
</div>

<div class="sr-only" aria-live="polite" aria-atomic="true" data-testid="live-region">
	{live.text}
</div>
