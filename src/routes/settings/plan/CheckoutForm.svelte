<script lang="ts">
	import { untrack } from 'svelte';
	import { superForm, type Infer, type SuperValidated } from 'sveltekit-superforms';
	import { m } from '#lib/paraglide/messages.js';
	import type { checkoutSchema } from '#lib/schemas/settings.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import {
		Field,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	/** Simulated checkout: collects what a real one would (name, country, optional VAT number). */
	interface Props {
		data: SuperValidated<Infer<typeof checkoutSchema>>;
		plan: string;
	}

	let { data, plan }: Props = $props();

	const { form, errors, enhance, submitting } = superForm(
		untrack(() => data),
		{ resetForm: false, invalidateAll: true }
	);
</script>

<form method="POST" action="?/checkout" use:enhance class="flex flex-col gap-6">
	<input type="hidden" name="plan" value={plan} />
	<Alert kind="info">{m.plan_simulated()}</Alert>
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
			data-testid="checkout-submit"
		>
			{#if $submitting}<Spinner size="sm" decorative />{/if}
			{m.plan_checkout_submit()}
		</Button>
	</div>
</form>
