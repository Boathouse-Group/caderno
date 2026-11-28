<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import Landing from '#lib/components/site/Landing.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const app = PUBLIC_APP_NAME;

	// Like the pricing page: signed-out visitors sign in first and land on the team tab.
	const teamTrial = $derived(
		data.user
			? resolve('/settings/team')
			: `${resolve('/login')}?${new URLSearchParams({ next: '/settings/team' })}`
	);
	// With the team plan configured but no trial to start, the business contact, as on the pricing page.
	const cta = $derived(
		data.trial
			? { href: teamTrial, label: m.pricing_team_trial() }
			: data.teamPlan
				? { href: `${resolve('/empresas')}#contact`, label: m.pricing_team_cta() }
				: {
						href: data.user ? resolve('/(notebook)/notes') : resolve('/login'),
						label: m.site_cta_open()
					}
	);
</script>

<Landing
	head={m.teams_head()}
	meta={m.teams_meta({ app })}
	title={m.teams_title()}
	lead={m.teams_lead()}
	{cta}
	sections={[
		{ title: m.teams_1_title(), body: m.teams_1_body() },
		{ title: m.teams_2_title(), body: m.teams_2_body() },
		{ title: m.teams_3_title(), body: m.teams_3_body() },
		{
			title: m.teams_4_title(),
			body: m.teams_4_body(),
			link: data.hosted ? { href: resolve('/precos'), label: m.home_plans_link() } : undefined
		}
	]}
>
	{#snippet hero()}
		{#if data.trial}
			<p class="text-lg text-ink-soft" data-testid="teams-trial-terms">
				{m.pricing_team_trial_terms({ days: data.trial.days, seats: data.trial.seats })}
			</p>
		{/if}
	{/snippet}
</Landing>
