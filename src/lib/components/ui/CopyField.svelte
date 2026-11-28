<script lang="ts">
	import Check from '@lucide/svelte/icons/check';
	import Copy from '@lucide/svelte/icons/copy';
	import type { ClassValue } from 'svelte/elements';
	import { m } from '#lib/paraglide/messages.js';
	import { Button } from '@ui-sdk/svelte/button';
	import { Field, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';

	interface Props {
		value: string;
		label: string;
		class?: ClassValue;
	}

	let { value, label, class: className }: Props = $props();

	let copied = $state(false);
	let timer: ReturnType<typeof setTimeout> | undefined;

	async function copy(event: MouseEvent) {
		try {
			await navigator.clipboard.writeText(value);
		} catch {
			// Clipboard blocked: select the text so the user can copy it by hand.
			const field = (event.currentTarget as HTMLElement).closest('[data-slot="field"]');
			field?.querySelector<HTMLInputElement>('[data-slot="input"]')?.select();
			return;
		}
		copied = true;
		clearTimeout(timer);
		timer = setTimeout(() => (copied = false), 2500);
	}
</script>

<Field class={className}>
	<FieldLabel>{label}</FieldLabel>
	<div class="flex flex-col gap-3 sm:flex-row sm:items-center">
		<Input
			readOnly
			{value}
			class="flex-1 bg-wash font-mono"
			onfocus={(e: FocusEvent) => (e.currentTarget as HTMLInputElement).select()}
		/>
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
