<script lang="ts">
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import Check from '@lucide/svelte/icons/check';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { GUIDE_CLIENTS } from '#lib/onboarding/clients.ts';
	import { GUIDE_NAMES } from '#lib/onboarding/guides.ts';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import CopyField from '#lib/components/ui/CopyField.svelte';

	/** The three first steps, live: it checks every few seconds until the assistant shows up. */
	interface Props {
		connectorUrl: string;
		connected: boolean;
		firstNote: string | null;
		activated: boolean;
	}

	let { connectorUrl, connected, firstNote, activated }: Props = $props();

	const waiting = $derived(!connected || !firstNote);

	$effect(() => {
		if (!waiting) return;
		const timer = setInterval(() => {
			if (document.visibilityState === 'visible') void invalidate('app:onboarding');
		}, 3000);
		return () => clearInterval(timer);
	});

	// Every guide but Gemini Enterprise's, which is for administrators. They open in the
	// settings, whose guide also links to the forms for a token or a manual client.
	const guides = GUIDE_CLIENTS.filter((client) => client !== 'gemini-enterprise').map((client) => ({
		client,
		label: GUIDE_NAMES[client],
		href: `${resolve('/settings/connections')}?assistant=${client}#connect-assistant`
	}));
</script>

{#snippet marker(done: boolean, n: number)}
	<span
		aria-hidden="true"
		class={[
			'grid size-9 shrink-0 place-items-center rounded-control border font-semibold',
			// Done: like a checked box, a sky fill with an ink mark inside a navy outline.
			done ? 'border-navy bg-sky text-ink' : 'border-line-strong bg-paper text-ink-soft'
		]}
	>
		{#if done}<Check class="size-5" strokeWidth={2.5} />{:else}{n}{/if}
	</span>
{/snippet}

<Card padding="lg" class="flex flex-col gap-8" data-testid="onboarding">
	<h2 class="text-3xl">{m.onboarding_title()}</h2>
	<ol class="flex flex-col gap-8">
		<li class="flex gap-4">
			{@render marker(connected, 1)}
			<div class="flex min-w-0 flex-1 flex-col gap-3">
				<!-- Connected: a tick that a word joiner keeps on the line of the last word; the status
				line below says it once to assistive technology. -->
				<p class="pt-1 text-xl font-semibold">
					{m.onboarding_step_connect()}{#if connected}<span class="whitespace-nowrap">
							&#8288;<Check
								aria-hidden="true"
								class="ml-1.5 inline-block size-6 align-[-0.25em] text-navy"
								strokeWidth={2.5}
								data-testid="onboarding-connect-done"
							/>
						</span>{/if}
				</p>
				<!-- Connected: the link and the guides stay in the settings' Connections tab. -->
				{#if !connected}
					<CopyField value={connectorUrl} label={m.notes_connector_label()} />
					<p
						class="flex flex-wrap items-center gap-2 text-ink-soft"
						data-testid="onboarding-guides"
					>
						{m.onboarding_guides()}
						{#each guides as g (g.client)}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
							<a
								href={g.href}
								class="inline-flex min-h-11 items-center rounded-control border border-line-strong px-3 text-button font-semibold text-ink hover:bg-wash sm:min-h-9"
							>
								{g.label}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/each}
					</p>
				{/if}
				<p
					class="flex items-center gap-2 font-semibold"
					data-testid="onboarding-status"
					aria-live="polite"
				>
					{#if connected}
						<span class="size-3 shrink-0 rounded-full bg-navy"></span>
						{m.onboarding_connected()}
					{:else}
						<span
							class="size-3 shrink-0 animate-pulse rounded-full border border-navy bg-sky motion-reduce:animate-none"
						></span>
						{m.onboarding_waiting()}
					{/if}
				</p>
			</div>
		</li>
		<li class="flex gap-4">
			{@render marker(Boolean(firstNote), 2)}
			<div class="flex min-w-0 flex-1 flex-col gap-3">
				<p class="pt-1 text-xl font-semibold">{m.onboarding_step_ask()}</p>
				<CopyField multiline value={m.onboarding_ask_sentence()} label={m.onboarding_ask_label()} />
			</div>
		</li>
		<li class="flex gap-4">
			{@render marker(activated, 3)}
			<div class="flex min-w-0 flex-1 flex-col gap-3">
				<p class="pt-1 text-xl font-semibold">{m.onboarding_step_open()}</p>
				{#if firstNote}
					<div>
						<Button data-variant="primary">
							{#snippet render({ props })}
								<a
									{...props}
									type={undefined}
									href={resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(firstNote) })}
									data-testid="onboarding-open"
								>
									{m.onboarding_open_note()}
								</a>
							{/snippet}
						</Button>
					</div>
				{:else}
					<p class="text-ink-muted">{m.onboarding_open_later()}</p>
				{/if}
			</div>
		</li>
	</ol>
</Card>
