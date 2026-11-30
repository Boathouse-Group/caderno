<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { m } from '#lib/paraglide/messages.js';
	import type { teamCheckoutSchema } from '#lib/schemas/settings.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import { prorateSeats } from '#lib/billing/proration.ts';
	import { leaveForStripe } from '#lib/billing/leave-for-stripe.ts';
	import { formatDate } from '#lib/format.ts';
	import { seatsHintShown } from '#lib/teams.ts';
	import type { CheckoutMessage } from './+page.server';
	import { prorationText, teamErrorText } from './texts';

	/** A paid team's change of seats, which keeps the current billing period. */
	export interface SeatChangeInfo {
		seats: number;
		periodStart: Date;
		periodEnd: Date;
		now: Date;
		seatAmount: { amount: number; currency: string } | null;
	}

	/**
	 * Checkout of the team plan: a new team (with its name), or the seats of the current one. A
	 * new paid period goes to Stripe's page, or is simulated where there is no Stripe.
	 */
	interface Props {
		data: SuperValidated<Infer<typeof teamCheckoutSchema>, CheckoutMessage>;
		creating: boolean;
		seatRange: { min: number; max: number | null };
		seatChange?: SeatChangeInfo | null;
		/** The form action, `?/checkout` unless given. */
		action?: string;
		payments: 'stripe' | 'simulated';
	}

	let {
		data,
		creating,
		seatRange,
		seatChange = null,
		action = '?/checkout',
		payments
	}: Props = $props();

	const { form, errors, enhance, submitting, message } = superForm(
		untrack(() => data),
		{ resetForm: false, invalidateAll: true, onResult: leaveForStripe }
	);

	/** The adjustment the seats on the form would bring, shown before the person confirms. */
	const preview = $derived.by(() => {
		const to = Number($form.seats);
		if (!seatChange || !Number.isInteger(to) || to < 1) return null;
		return prorationText(
			prorateSeats({
				from: seatChange.seats,
				to,
				periodStart: new Date(seatChange.periodStart),
				periodEnd: new Date(seatChange.periodEnd),
				now: new Date(seatChange.now),
				seatAmount: seatChange.seatAmount?.amount ?? null
			}),
			seatChange.seatAmount?.currency ?? null
		);
	});
</script>

<form method="POST" {action} use:enhance class="flex flex-col gap-6">
	{#if payments === 'simulated'}
		<Alert kind="info">{m.plan_simulated()}</Alert>
	{:else if !seatChange}
		<!-- A change of seats is charged on the card the team pays with, with no page of its own. -->
		<Alert kind="info">{m.plan_checkout_stripe()}</Alert>
	{/if}
	{#if $message?.kind === 'paid'}
		<Alert kind="success">{m.team_paid()}</Alert>
	{:else if $message?.kind === 'unavailable'}
		<Alert kind="error" data-testid="team-checkout-unavailable">
			{m.team_checkout_unavailable()}
		</Alert>
	{:else if $message?.kind === 'seats'}
		<Alert kind="success" data-testid="team-seats-changed">
			{m.team_seats_changed({ seats: $message.seats })}
			{prorationText($message.proration, $message.currency)}
		</Alert>
	{/if}
	{#if creating}
		<Field invalid={!!$errors.teamName}>
			<FieldLabel>{m.team_name_label()}</FieldLabel>
			<Input
				name="teamName"
				required
				maxlength={60}
				class="max-w-field"
				bind:value={$form.teamName}
			/>
			{#if $errors.teamName}
				<FieldError match>
					{teamErrorText($errors.teamName[0]) ?? m.team_name_invalid()}
				</FieldError>
			{/if}
		</Field>
	{/if}
	{#if seatChange}
		<!-- A change of seats keeps the period and its billing. -->
		<input type="hidden" name="interval" value={$form.interval} />
		<p class="text-lg text-ink-soft">
			{m.team_seats_keep_period({ date: formatDate(seatChange.periodEnd) })}
		</p>
	{:else}
		<FieldSet>
			<FieldLegend>{m.plan_checkout_interval()}</FieldLegend>
			<div class="grid max-w-choices gap-4 sm:grid-cols-2">
				<RadioCard
					name="interval"
					value="month"
					title={m.plan_interval_month()}
					bind:group={$form.interval}
				/>
				<RadioCard
					name="interval"
					value="year"
					title={m.plan_interval_year()}
					bind:group={$form.interval}
				/>
			</div>
		</FieldSet>
	{/if}
	<Field invalid={!!$errors.seats}>
		<FieldLabel>{m.team_seats_label()}</FieldLabel>
		{#if seatsHintShown(seatRange)}
			<FieldDescription>
				{seatRange.max === null
					? m.team_seats_hint({ min: seatRange.min })
					: m.team_seats_hint_max({ min: seatRange.min, max: seatRange.max })}
			</FieldDescription>
		{/if}
		<!-- A native number field: the ui-sdk Number Input submits its value only once hydrated. -->
		<FieldControl>
			{#snippet render({ props })}
				<input
					{...props}
					name="seats"
					type="number"
					min={seatRange.min}
					max={seatRange.max ?? undefined}
					required
					class="max-w-field-number"
					bind:value={$form.seats}
				/>
			{/snippet}
		</FieldControl>
		{#if $errors.seats}
			<FieldError match>{teamErrorText($errors.seats[0]) ?? m.team_seats_invalid()}</FieldError>
		{/if}
	</Field>
	{#if seatChange}
		<!-- Read out as the number of seats changes. -->
		<p
			role="status"
			class="rounded-card border border-line bg-wash p-4 text-lg"
			data-testid="team-seats-preview"
		>
			{preview ?? ''}
		</p>
	{/if}
	<Field invalid={!!$errors.name}>
		<FieldLabel>{m.plan_checkout_name()}</FieldLabel>
		<Input name="name" required class="max-w-field" bind:value={$form.name} />
		{#if $errors.name}<FieldError match>{m.plan_checkout_name_invalid()}</FieldError>{/if}
	</Field>
	<Field invalid={!!$errors.country}>
		<FieldLabel>{m.plan_checkout_country()}</FieldLabel>
		<FieldDescription>{m.plan_checkout_country_hint()}</FieldDescription>
		<Input
			name="country"
			maxlength={2}
			required
			class="max-w-field-code"
			bind:value={$form.country}
		/>
		{#if $errors.country}<FieldError match>{m.plan_checkout_country_invalid()}</FieldError>{/if}
	</Field>
	<Field>
		<FieldLabel>{m.plan_checkout_vat()}</FieldLabel>
		<FieldDescription>{m.plan_checkout_vat_hint()}</FieldDescription>
		<Input name="vatNumber" class="max-w-field" bind:value={$form.vatNumber} />
	</Field>
	<div>
		<Button
			data-variant="primary"
			type="submit"
			disabled={$submitting}
			data-testid="team-checkout-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{seatChange ? m.team_seats_submit() : m.plan_checkout_submit()}
		</Button>
	</div>
</form>
