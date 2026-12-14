<script lang="ts">
	import { onMount, type Snippet } from 'svelte';
	import type { ClassValue } from 'svelte/elements';

	interface Props {
		name?: string;
		value?: string;
		/** Bind this for a single yes/no box. */
		checked?: boolean;
		/** Bind this for a list of boxes that share one array. */
		group?: string[];
		label: string;
		description?: string;
		/** An icon before the label, part of the accessible name when it has one. */
		icon?: Snippet;
		/** Extra content after the label, left out of the accessible name. */
		aside?: Snippet;
		disabled?: boolean;
		class?: ClassValue;
	}

	let {
		name,
		value,
		checked = $bindable(false),
		group = $bindable(),
		label,
		description,
		icon,
		aside,
		disabled = false,
		class: className
	}: Props = $props();

	const uid = $props.id();
	const descriptionId = `checkbox-${uid}-description`;
	// The checked look and the focus ring come from theme.css.
	const box = 'mt-1 size-5 shrink-0 cursor-pointer rounded-check border border-ink-muted';

	let hydrated = false;
	onMount(() => (hydrated = true));

	const inGroup = () => value !== undefined && group !== undefined && group.includes(value);

	function putInGroup(on: boolean) {
		if (value === undefined || group === undefined) return;
		const rest = group.filter((v) => v !== value);
		group = on ? [...rest, value] : rest;
	}

	function setInGroup(on: boolean) {
		// While hydrating, bind:group on the radios above still takes their state from the page
		// in a microtask, and a change to the shared form before then would reset them.
		if (hydrated) putInGroup(on);
		else queueMicrotask(() => putInGroup(on));
	}
</script>

<div
	class={[
		'relative flex min-h-11 items-start gap-3 rounded-control px-3 py-2.5 transition-colors hover:bg-wash',
		disabled && 'opacity-50',
		className
	]}
>
	{#if group !== undefined}
		<!--
			bind:group only sees the inputs of one component instance, so the box binds its own
			state to the shared array. bind:checked also keeps a box ticked before hydration.
		-->
		<input
			id="checkbox-{uid}"
			type="checkbox"
			class={box}
			{name}
			{value}
			{disabled}
			aria-describedby={description ? descriptionId : undefined}
			bind:checked={inGroup, setInGroup}
		/>
	{:else}
		<input
			id="checkbox-{uid}"
			type="checkbox"
			class={box}
			{name}
			{value}
			{disabled}
			aria-describedby={description ? descriptionId : undefined}
			bind:checked
		/>
	{/if}
	<span class="flex min-w-0 flex-1 flex-col">
		<span class="flex flex-wrap items-baseline justify-between gap-x-3">
			<!-- The whole row is the touch target: the label stretches over it. -->
			<label
				for="checkbox-{uid}"
				class="cursor-pointer text-lg font-medium break-words after:absolute after:inset-0 after:rounded-control"
			>
				{@render icon?.()}{label}
			</label>
			{#if aside}{@render aside()}{/if}
		</span>
		{#if description}
			<span id={descriptionId} class="text-base text-ink-muted">{description}</span>
		{/if}
	</span>
</div>
