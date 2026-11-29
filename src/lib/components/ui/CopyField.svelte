<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import { Textarea } from '@ui-sdk/svelte/textarea';

	interface Props {
		value: string;
		label: string;
		/**
		 * A text longer than a line, such as a prompt: it wraps in a box as tall as the text,
		 * up to a maximum, and scrolls past it, so all of it can be read before copying.
		 */
		multiline?: boolean;
		class?: ClassValue;
	}

	let { value, label, multiline = false, class: className }: Props = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy(event: MouseEvent) {
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			// Clipboard blocked: select the text so the user can copy it by hand.
			const field = (event.currentTarget as HTMLElement).closest('[data-slot="field"]');
			field
				?.querySelector<HTMLInputElement | HTMLTextAreaElement>(
					'[data-slot="input"], [data-slot="textarea"]'
				)
				?.select();
			return;
		}
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), 2500);
	}
</script>

<Field class={className}>
	<FieldLabel>{label}</FieldLabel>
	<div
		class={['flex flex-col gap-3 sm:flex-row', multiline ? 'sm:items-start' : 'sm:items-center']}
	>
		{#if multiline}
			<Textarea
				readOnly
				{value}
				autoResize
				rows={1}
				class="max-h-40 min-h-(--field-min-size) flex-1 resize-none overflow-y-auto bg-wash font-mono"
			/>
		{:else}
			<Input
				readOnly
				{value}
				class="flex-1 bg-wash font-mono"
				onfocus={(e: FocusEvent) => (e.currentTarget as HTMLInputElement).select()}
			/>
		{/if}
		<Button
			data-variant={copied ? 'secondary' : 'primary'}
			onclick={copy}
			pendingAnnouncement={m.common_loading()}
			class="shrink-0"
		>
			{#if copied}
				<Check aria-hidden="true" class="size-5" />
				{m.common_copied()}
			{:else}
				<Copy aria-hidden="true" class="size-5" />
				{m.common_copy()}
			{/if}
		</Button>
	</div>
	<span class="sr-only" aria-live="polite">{copied ? m.common_copied() : ''}</span>
</Field>
