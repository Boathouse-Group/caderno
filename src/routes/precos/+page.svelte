<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Check from '@lucide/svelte/icons/check';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import Landing from '#lib/components/site/Landing.svelte';
	import CompanyBand from '#lib/components/site/CompanyBand.svelte';
	import { minimumSeatsMatter } from '#lib/teams.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	type Plan = PageProps['data']['plans'][number];

	const planName = (id: string) =>
		({ free: m.plan_name_free(), personal: m.plan_name_personal(), team: m.plan_name_team() })[
			id
		] ?? id;

	function features(plan: Plan): string[] {
		const list = [
			plan.notes === null ? m.pricing_notes_unlimited() : m.pricing_notes({ count: plan.notes })
		];
		if (plan.notes !== null && plan.notesPerAcceptedInvite > 0 && plan.notesMax !== null) {
			list.push(
				m.pricing_notes_invites({ count: plan.notesPerAcceptedInvite, max: plan.notesMax })
			);
		}
		list.push(
			plan.assistants === null
				? m.pricing_assistants_unlimited()
				: m.pricing_assistants({ count: plan.assistants }),
			plan.sharedFolders === null
				? m.pricing_shared_unlimited()
				: m.pricing_shared({ count: plan.sharedFolders }),
			plan.historyDays === null
				? m.pricing_history_all()
				: m.pricing_history({ count: plan.historyDays }),
			m.pricing_export()
		);
		return list;
	}

	const teamFeatures = $derived(
		data.team
			? [
					m.pricing_team_everything({ plan: planName(data.team.memberPlan) }),
					m.pricing_team_notes(),
					m.pricing_team_skills(),
					m.pricing_team_admin(),
					m.pricing_team_invoice(),
					m.pricing_team_audit(),
					m.pricing_team_support()
				]
			: []
	);
	const enterpriseFeatures = $derived([
		...(data.team ? [m.pricing_enterprise_everything({ plan: m.plan_name_team() })] : []),
		m.pricing_enterprise_support(),
		m.pricing_enterprise_contract(),
		m.pricing_enterprise_security(),
		m.pricing_enterprise_hosting(),
		m.pricing_enterprise_install()
	]);

	const start = $derived(data.user ? resolve('/(notebook)/notes') : resolve('/login'));
	const upgrade = $derived(data.user ? resolve('/settings/plan') : resolve('/login'));
	// Signed-out visitors sign in first and land on the team tab, where the trial starts.
	const teamTrial = $derived(
		data.user
			? resolve('/settings/team')
			: `${resolve('/login')}?${new URLSearchParams({ next: '/settings/team' })}`
	);
</script>

<!-- On the navy card (`navy`) text is white, secondary text `on-navy-soft` and check marks sun. -->
{#snippet price(
	amount: string,
	period: string,
	year?: string,
	vatIncluded?: boolean | null,
	navy = false
)}
	<div class="flex flex-col gap-1">
		<p class="flex flex-col">
			<span class="font-display text-5xl font-semibold">{amount}</span>
			<span class={['text-lg', navy ? 'text-on-navy-soft' : 'text-ink-soft']}>{period}</span>
		</p>
		{#if year}
			<p class={['text-base', navy ? 'text-on-navy-soft' : 'text-ink-muted']}>{year}</p>
		{/if}
		{#if vatIncluded !== undefined && vatIncluded !== null}
			<p
				class={['text-base', navy ? 'text-on-navy-soft' : 'text-ink-muted']}
				data-testid="pricing-vat"
			>
				{vatIncluded ? m.pricing_vat_included() : m.pricing_vat_excluded()}
			</p>
		{/if}
	</div>
{/snippet}

{#snippet featureList(items: string[], navy = false)}
	<ul class="flex flex-col gap-3 text-lg">
		{#each items as feature (feature)}
			<li class="flex gap-3">
				<Check
					aria-hidden="true"
					class={['mt-1 size-5 shrink-0', navy ? 'text-sun' : 'text-navy']}
					strokeWidth={2.5}
				/>
				{feature}
			</li>
		{/each}
	</ul>
{/snippet}

<Landing
	head={m.pricing_head()}
	meta={m.pricing_meta({ app: PUBLIC_APP_NAME })}
	title={m.pricing_title()}
	lead={m.pricing_lead()}
	cta={{ href: start, label: m.site_cta_open() }}
>
	<section class="border-t border-line bg-surface" aria-labelledby="plans-title">
		<div class="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-16 sm:px-8 sm:py-20">
			<h2 id="plans-title" class="sr-only">{m.pricing_head()}</h2>
			{#if !data.hosted}
				<Card tone="selection" shadow="none" padding="lg">
					<p class="text-xl">{m.plan_self_hosted()}</p>
				</Card>
			{:else}
				{#if !data.pricesShown}
					<p class="text-lg text-ink-soft" data-testid="pricing-hosted-note">
						{m.pricing_prices_hosted()}
					</p>
				{/if}
				<ul class="grid items-stretch gap-8 md:grid-cols-2 xl:grid-cols-4 xl:gap-6">
					{#each data.plans as plan (plan.id)}
						<li>
							<Card
								as="article"
								class="flex h-full flex-col gap-6 xl:p-6"
								data-testid="pricing-plan"
							>
								<h3 class="text-3xl">{planName(plan.id)}</h3>
								{#if plan.price}
									{@render price(
										plan.price.month,
										m.pricing_per_month(),
										m.pricing_per_year({ amount: plan.price.year }),
										plan.price.vatIncluded
									)}
								{:else if plan.isDefault && !plan.checkout && data.free}
									{@render price(data.free, m.pricing_free_period())}
								{/if}
								{@render featureList(features(plan))}
								<div class="mt-auto pt-2">
									{#if plan.checkout}
										<Button data-variant="secondary">
											{#snippet render({ props })}
												<a {...props} type={undefined} href={upgrade}>
													{m.pricing_choose({ plan: planName(plan.id) })}
												</a>
											{/snippet}
										</Button>
									{:else}
										<Button data-variant="secondary">
											{#snippet render({ props })}
												<a {...props} type={undefined} href={start}>{m.pricing_start()}</a>
											{/snippet}
										</Button>
									{/if}
								</div>
							</Card>
						</li>
					{/each}
					{#if data.team}
						<li>
							<Card
								as="article"
								tone="navy"
								class="flex h-full flex-col gap-6 xl:p-6"
								data-testid="pricing-team"
							>
								<div class="flex flex-col gap-2">
									<h3 class="text-3xl">{m.plan_name_team()}</h3>
									{#if minimumSeatsMatter(data.team.minSeats)}
										<p class="text-lg text-on-navy-soft">
											{m.pricing_team_for({ count: data.team.minSeats })}
										</p>
									{/if}
								</div>
								{#if data.team.price}
									{@render price(
										data.team.price.month,
										m.pricing_per_person_month(),
										m.pricing_per_person_year({ amount: data.team.price.year }),
										data.team.price.vatIncluded,
										true
									)}
								{/if}
								{@render featureList(teamFeatures, true)}
								<div class="mt-auto flex flex-col gap-4 pt-2">
									{#if data.team.trial}
										<p class="text-base text-on-navy-soft" data-testid="pricing-team-trial-terms">
											{m.pricing_team_trial_terms({
												days: data.team.trial.days,
												seats: data.team.trial.seats
											})}
										</p>
									{/if}
									<div>
										<Button data-variant="sun">
											{#snippet render({ props })}
												<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() -->
												{#if data.team?.trial}
													<a
														{...props}
														type={undefined}
														href={teamTrial}
														data-testid="pricing-team-trial"
													>
														{m.pricing_team_trial()}
													</a>
												{:else}
													<!-- Nothing to start here: the card leads to the business contact. -->
													<a
														{...props}
														type={undefined}
														href={`${resolve('/empresas')}#contact`}
														data-testid="pricing-team-contact"
													>
														{m.pricing_team_cta()}
													</a>
												{/if}
												<!-- eslint-enable svelte/no-navigation-without-resolve -->
											{/snippet}
										</Button>
									</div>
								</div>
							</Card>
						</li>
					{/if}
					<li>
						<Card
							as="article"
							class="flex h-full flex-col gap-6 xl:p-6"
							data-testid="pricing-enterprise"
						>
							<div class="flex flex-col gap-2">
								<h3 class="text-3xl">{m.pricing_enterprise_name()}</h3>
								<p class="text-lg">{m.pricing_enterprise_body()}</p>
							</div>
							{@render featureList(enterpriseFeatures)}
							<div class="mt-auto pt-2">
								<Button data-variant="secondary">
									{#snippet render({ props })}
										<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() and a fragment -->
										<a {...props} type={undefined} href={`${resolve('/empresas')}#contact`}>
											{m.pricing_team_cta()}
										</a>
									{/snippet}
								</Button>
							</div>
						</Card>
					</li>
				</ul>
			{/if}
			<p class="text-lg">
				{m.pricing_self_hosted()}
				<a
					href={resolve('/self-hosted')}
					class="font-semibold text-navy underline underline-offset-4"
				>
					{m.site_link_self_hosted()}
				</a>
			</p>
		</div>
	</section>

	<CompanyBand />
</Landing>
