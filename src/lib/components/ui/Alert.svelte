<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import type { ClassValue, HTMLAttributes } from 'svelte/elements';
	import CircleAlert from '@lucide/svelte/icons/circle-alert';
	import CircleCheck from '@lucide/svelte/icons/circle-check';
	import Info from '@lucide/svelte/icons/info';
	import { announce } from './live.svelte.ts';

	interface Props extends Omit<
		HTMLAttributes<HTMLDivElement>,
		'class' | 'children' | 'title' | 'role'
	> {
		kind?: 'info' | 'success' | 'error';
		title?: string;
		/** Buttons or links shown under the text. */
		actions?: Snippet;
		class?: ClassValue;
		children?: Snippet;
	}

	let { kind = 'info', title, actions, class: className, children, ...rest }: Props = $props();

	const Icon = $derived(kind === 'error' ? CircleAlert : kind === 'success' ? CircleCheck : Info);

	let box = $state<HTMLDivElement>();

	// An error is an alert, read out as it appears. A success that appears after the page has
	// loaded is read out through the app's live region. An info box is plain text.
	onMount(() => {
		if (kind === 'success' && box) announce(box.innerText);
	});
</script>

<div
	bind:this={box}
	role={kind === 'error' ? 'alert' : undefined}
	class={[
		'flex gap-4 rounded-card border p-5',
		kind === 'info' && 'border-line bg-surface',
		kind === 'success' && 'border-line bg-selection',
		kind === 'error' && 'border-danger bg-danger-soft',
		className
	]}
	{...rest}
>
	<Icon
		aria-hidden="true"
		class={['mt-0.5 size-6 shrink-0', kind === 'error' ? 'text-danger' : 'text-navy']}
		strokeWidth={2}
	/>
	<div class="flex min-w-0 flex-col gap-1">
		{#if title}
			<p class="text-lg font-bold">{title}</p>
		{/if}
		{#if children}
			<div class="text-lg">{@render children()}</div>
		{/if}
		{#if actions}
			<div class="mt-3 flex flex-wrap gap-3">{@render actions()}</div>
		{/if}
	</div>
</div>
