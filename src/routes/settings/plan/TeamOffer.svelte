<script lang="ts">
	import CreditCard from '@lucide/svelte/icons/credit-card';
	import Sparkles from '@lucide/svelte/icons/sparkles';
	import { m } from '#lib/paraglide/messages.js';
	import { minimumSeatsMatter } from '#lib/teams.ts';
	import type { PageData } from './$types';
	import TeamCheckoutForm from '../team/TeamCheckoutForm.svelte';
	import TeamNameForm from '../team/TeamNameForm.svelte';
	import TeamTrialForm from '../team/TeamTrialForm.svelte';

	/**
	 * What someone without a team is offered: where plans exist, the trial (where configured)
	 * and the purchase, given only while the team checkout is on; otherwise a new team, where
	 * the installation allows it. Shown in the plan page's window, or on the page itself
	 * (`?team`) without JavaScript.
	 */
	interface Props {
		offer: NonNullable<NonNullable<PageData['team']>['offer']>;
		/** The level of this offer's headings. */
		level: 3 | 4;
	}

	let { offer, level }: Props = $props();

	const heading = $derived(`h${level}`);
	// The actions keep `?team`, so a refused form without JavaScript comes back to this offer.
	const action = (name: string) => `?team&/${name}`;
</script>

{#if !offer.plans}
	<div class="flex flex-col gap-4" data-testid="team-create">
		<p class="text-lg text-ink-soft">{m.team_create_body()}</p>
		{#if offer.mayCreate}
			<TeamNameForm
				data={offer.createForm}
				kind="create"
				action={action('teamCreate')}
				submitLabel={m.team_create_submit()}
			/>
		{:else}
			<p class="text-lg text-ink-muted" data-testid="team-create-closed">
				{m.team_create_closed()}
			</p>
		{/if}
	</div>
{:else}
	<div class="flex flex-col gap-8">
		{#if offer.trial}
			<section class="flex flex-col gap-4" data-testid="team-offer-trial">
				<svelte:element this={heading} class="flex items-center gap-3 text-2xl">
					<Sparkles aria-hidden="true" class="size-6 text-navy" />
					{m.team_trial_title()}
				</svelte:element>
				<p class="text-lg text-ink-soft">
					{m.team_trial_body({ days: offer.trial.days, seats: offer.trial.seats })}
				</p>
				{#if offer.trialAvailable}
					<TeamTrialForm data={offer.trialForm} action={action('teamTrial')} />
				{:else}
					<p class="text-lg text-ink-muted" data-testid="team-trial-used">
						{m.team_trial_used()}
					</p>
				{/if}
			</section>
		{/if}
		{#if offer.checkout}
			<section class="flex flex-col gap-4" data-testid="team-offer-buy">
				<svelte:element this={heading} class="flex items-center gap-3 text-2xl">
					<CreditCard aria-hidden="true" class="size-6 text-navy" />
					{m.team_buy_title()}
				</svelte:element>
				{#if minimumSeatsMatter(offer.seatRange.min)}
					<p class="text-lg text-ink-soft">{m.team_buy_body({ min: offer.seatRange.min })}</p>
				{/if}
				<TeamCheckoutForm
					data={offer.checkoutForm}
					creating
					seatRange={offer.seatRange}
					action={action('teamCheckout')}
					payments={offer.payments}
				/>
			</section>
		{/if}
	</div>
{/if}
