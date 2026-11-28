<script lang="ts">
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { m } from '#lib/paraglide/messages.js';
	import InstanceSettingsForm from '#lib/components/instance/InstanceSettingsForm.svelte';
	import AccountStep from './AccountStep.svelte';
	import CodeStep from './CodeStep.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const steps = [
		{ id: 'code', label: m.setup_step_code },
		{ id: 'settings', label: m.setup_step_settings },
		{ id: 'account', label: m.setup_step_account }
	] as const;
	const current = $derived(steps.findIndex((s) => s.id === data.step));
</script>

<svelte:head>
	<title>{m.setup_title({ app: PUBLIC_APP_NAME })}</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="mx-auto flex w-full max-w-3xl flex-col gap-10 px-4 py-12 sm:px-8">
	<header class="flex flex-col gap-6">
		<h1 class="text-4xl text-balance sm:text-5xl">{m.setup_title({ app: PUBLIC_APP_NAME })}</h1>
		<ol aria-label={m.setup_steps_label()} class="flex flex-wrap gap-2">
			{#each steps as step, index (step.id)}
				<li
					aria-current={index === current ? 'step' : undefined}
					class={[
						'rounded-control px-3 py-1.5 text-button font-semibold',
						index === current ? 'bg-selection text-ink' : 'text-ink-muted'
					]}
				>
					{index + 1}. {step.label()}
				</li>
			{/each}
		</ol>
	</header>

	<!-- Each step mounts its own form, so a step change starts it fresh. -->
	{#if data.step === 'code'}
		<CodeStep data={data.codeForm} linkRejected={data.linkRejected} moved={data.moved} />
	{:else if data.step === 'settings' && data.settings}
		<div class="flex flex-col gap-3">
			<h2 class="text-3xl">{m.setup_settings_title()}</h2>
			<p class="text-xl text-ink-soft">{m.setup_settings_intro()}</p>
		</div>
		<InstanceSettingsForm data={data.settings} submitLabel={m.setup_settings_submit()} />
	{:else if data.step === 'account' && data.account}
		<AccountStep data={data.account} />
	{/if}
</div>
