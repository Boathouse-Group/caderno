<script lang="ts">
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import Download from '@lucide/svelte/icons/download';
	import { m } from '#lib/paraglide/messages.js';
	import { formatDate } from '#lib/format.ts';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import { Field, FieldControl, FieldLabel, FieldLegend, FieldSet } from '@ui-sdk/svelte/field';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const reasons = $derived([
		{ value: 'too_expensive', label: m.cancel_reason_too_expensive() },
		{ value: 'not_using', label: m.cancel_reason_not_using() },
		{ value: 'missing_feature', label: m.cancel_reason_missing_feature() },
		{ value: 'other_tool', label: m.cancel_reason_other_tool() },
		{ value: 'other', label: m.cancel_reason_other() }
	]);
	let reason = $state('');
	let months = $state('1');
</script>

<svelte:head>
	<title>{m.cancel_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<!-- One form: the answer goes with whichever choice the person makes. -->
<form method="POST" action="?/cancel" class="flex flex-col gap-10" data-testid="cancel-form">
	<Card padding="lg" class="flex flex-col gap-6">
		<h2 class="text-3xl">{m.cancel_title()}</h2>
		<p class="text-lg text-ink-soft">{m.cancel_intro()}</p>
		<FieldSet>
			<FieldLegend>{m.cancel_question()}</FieldLegend>
			<div class="grid max-w-choices gap-3 sm:grid-cols-2">
				{#each reasons as r (r.value)}
					<RadioCard name="reason" value={r.value} title={r.label} bind:group={reason} />
				{/each}
			</div>
		</FieldSet>
	</Card>

	{#if data.periodEnd}
		<Card padding="lg" class="flex flex-col gap-5">
			<h2 class="text-2xl">{m.cancel_pause_title()}</h2>
			<p class="text-lg text-ink-soft">
				{m.cancel_pause_body({ date: formatDate(data.periodEnd) })}
			</p>
			<!-- A native select: the form also works before the page's scripts load. -->
			<Field>
				<FieldLabel>{m.cancel_pause_months()}</FieldLabel>
				<FieldControl>
					{#snippet render({ props })}
						<select {...props} name="months" bind:value={months} class="max-w-field-number">
							{#each ['1', '2', '3'] as n (n)}<option value={n}>{n}</option>{/each}
						</select>
					{/snippet}
				</FieldControl>
			</Field>
			<div>
				<Button
					type="submit"
					data-variant="secondary"
					formaction="?/pause"
					data-testid="cancel-pause"
				>
					{m.cancel_pause_action()}
				</Button>
			</div>
		</Card>
	{/if}

	{#if data.canSwitchToAnnual}
		<Card padding="lg" class="flex flex-col gap-5">
			<h2 class="text-2xl">{m.cancel_annual_title()}</h2>
			<p class="text-lg text-ink-soft">{m.cancel_annual_body()}</p>
			<div>
				<Button
					type="submit"
					data-variant="secondary"
					formaction="?/annual"
					data-testid="cancel-annual"
				>
					{m.cancel_annual_action()}
				</Button>
			</div>
		</Card>
	{/if}

	<Card padding="lg" class="flex flex-col gap-5">
		<h2 class="flex items-center gap-3 text-2xl">
			<Download aria-hidden="true" class="size-6 text-navy" />
			{m.cancel_export_title()}
		</h2>
		<p class="text-lg text-ink-soft">{m.cancel_export_body()}</p>
		<div>
			<Button type="submit" data-variant="secondary" form="cancel-export">
				{m.data_export_action()}
			</Button>
		</div>
	</Card>

	<div class="flex flex-wrap gap-4">
		<Button type="submit" data-variant="danger" data-testid="cancel-confirm">
			{m.cancel_confirm()}
		</Button>
		<Button data-variant="ghost">
			{#snippet render({ props })}
				<a {...props} type={undefined} href={resolve('/settings/plan')}>{m.plan_keep()}</a>
			{/snippet}
		</Button>
	</div>
</form>
<!-- The export button above posts this form: forms cannot nest. -->
<form id="cancel-export" method="POST" action={resolve('/export/notebook.zip')} hidden></form>
