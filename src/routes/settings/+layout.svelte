<script lang="ts">
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/paraglide/messages.js';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const tabs = $derived([
		{ href: resolve('/settings/connections'), label: m.settings_tab_connections() },
		{ href: resolve('/settings/folders'), label: m.settings_tab_folders() },
		{ href: resolve('/settings/sharing'), label: m.settings_tab_sharing() },
		{ href: resolve('/settings/skills'), label: m.settings_tab_skills() },
		{ href: resolve('/settings/activity'), label: m.settings_tab_activity() },
		{ href: resolve('/settings/sign-in'), label: m.settings_tab_sign_in() },
		{ href: resolve('/settings/data'), label: m.settings_tab_data() },
		{ href: resolve('/settings/plan'), label: m.settings_tab_plan() },
		...(data.teamAdmin ? [{ href: resolve('/settings/team'), label: m.settings_tab_team() }] : []),
		// Only the admins of the installation.
		...(data.instanceAdmin
			? [{ href: resolve('/settings/admin'), label: m.settings_tab_admin() }]
			: [])
	]);
</script>

<!--
	The page width of every signed-in page (1280 px with its padding), as in the notebook, 18 px
	under the header's logo line.
-->
<div
	class="mx-auto flex w-full max-w-7xl flex-col gap-10 px-4 pt-4.5 pb-12 sm:px-8"
	data-testid="settings-page"
>
	<header class="flex flex-col gap-6">
		<h1 class="text-4xl sm:text-5xl">{m.settings_title()}</h1>
		<nav aria-label={m.settings_title()} class="flex flex-wrap gap-2">
			{#each tabs as tab (tab.href)}
				<!-- A tab's own pages (deleting the account under the data) keep it current. -->
				{@const current =
					page.url.pathname === tab.href || page.url.pathname.startsWith(`${tab.href}/`)}
				<a
					href={tab.href}
					aria-current={current ? 'page' : undefined}
					class={[
						'inline-flex min-h-11 items-center rounded-control px-3 text-button font-semibold sm:min-h-10',
						current ? 'bg-selection text-ink' : 'text-ink-soft hover:bg-wash hover:text-ink'
					]}
				>
					{tab.label}
				</a>
			{/each}
		</nav>
	</header>

	<!-- Another tab: only its content rises into place (layout.css); the title and tabs stay. -->
	<div class="flex min-w-0 flex-col gap-10" data-page-transition-inner>
		{@render children()}
	</div>
</div>
