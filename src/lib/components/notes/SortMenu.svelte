<!--
@component
The order of the notes sidebar (decision 0163): an icon button that opens a menu with the two
orders, the one in use checked. A choice posts to the notebook's `order` action, which saves it
on the account, and the sidebar loads again. The save is an idempotent upsert and the list on
screen can be older than the account, so a choice made while no save runs is always posted. The
check mark follows the list on screen and never the choice, so a save that fails leaves both as
they were and sets `failed`, which goes away at the next choice and when the order on screen
changes. A choice made while a save runs is kept, and the last one is posted when that save
ends, if the save failed or sent another order. The menu needs scripts, so without them the
button does not show.
-->
<script lang="ts">
	import {
		Menu,
		MenuContent,
		MenuItemIndicator,
		MenuRadioGroup,
		MenuRadioItem,
		MenuTrigger
	} from '@ui-sdk/svelte/menu';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import ArrowDownUp from '@lucide/svelte/icons/arrow-down-up';
	import Check from '@lucide/svelte/icons/check';
	import { untrack } from 'svelte';
	import { enhance as kitEnhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import type { ClassValue } from 'svelte/elements';
	import { holdForTooltip } from '#lib/components/ui/hold-for-tooltip.ts';
	import { NOTE_ORDERS, type NoteOrder } from '#lib/notes/order.ts';
	import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** The order of the list on screen. */
		order: NoteOrder;
		/** The last choice was not saved. */
		failed?: boolean;
		class?: ClassValue;
	}

	let { order, failed = $bindable(false), class: className }: Props = $props();

	const choices: { value: NoteOrder; label: () => string }[] = [
		{ value: 'name', label: m.notes_sort_name },
		{ value: 'changed', label: m.notes_sort_changed }
	];

	let form = $state<HTMLFormElement>();
	let input = $state<HTMLInputElement>();
	let saving = false;
	/** The order the running save sent. */
	let sent: FormDataEntryValue | null = null;
	/** The last choice made while a save runs. */
	let latest: NoteOrder | undefined;
	/** Shown by a long press: touch screens have no hover. */
	let tip = $state(false);

	// A new order on screen makes the message about an earlier save stale.
	$effect(() => {
		void order;
		untrack(() => (failed = false));
	});

	function post(value: NoteOrder) {
		if (!form || !input) return;
		input.value = value;
		form.requestSubmit();
	}

	function choose(value: string) {
		const picked = NOTE_ORDERS.find((known) => known === value);
		if (!picked) return;
		failed = false;
		if (saving) latest = picked;
		else post(picked);
	}

	// Choosing the order that is checked changes no value, so the group says nothing; the press
	// that closes the menu names the item.
	function onOpenChange(open: boolean, details: { reason: string; event?: Event }) {
		if (open || details.reason !== 'item-press') return;
		const item = (details.event?.target as Element | null)?.closest('[role="menuitemradio"]');
		const value = item?.getAttribute('data-value');
		if (value === order) choose(value);
	}

	const save: SubmitFunction = ({ formData }) => {
		saving = true;
		failed = false;
		sent = formData.get('order');
		return async ({ result }) => {
			const ok = result.type === 'success';
			let again: NoteOrder | undefined;
			try {
				if (ok) await invalidate(NOTEBOOK_DEPENDENCY);
				else failed = true;
			} catch {
				failed = true;
			} finally {
				saving = false;
				again = latest;
				latest = undefined;
			}
			if (again !== undefined && (!ok || again !== sent)) post(again);
		};
	};
</script>

<Menu {onOpenChange}>
	<Tooltip type="label" bind:open={tip}>
		<TooltipTrigger aria-label={m.notes_sort()}>
			{#snippet render({ props })}
				<MenuTrigger
					{...props}
					data-variant="icon"
					data-testid="notes-sort"
					class={[
						'grid size-11 cursor-pointer place-items-center rounded-control text-navy hover:bg-wash data-open:bg-wash lg:size-9 noscript:hidden',
						className
					]}
					{@attach holdForTooltip(() => {
						tip = true;
					})}
				>
					<ArrowDownUp aria-hidden="true" class="size-4" />
				</MenuTrigger>
			{/snippet}
		</TooltipTrigger>
		<TooltipContent side="bottom">{m.notes_sort()}</TooltipContent>
	</Tooltip>
	<MenuContent align="end" sideOffset={4} aria-label={m.notes_sort()}>
		<MenuRadioGroup
			bind:value={() => order, () => {}}
			onValueChange={choose}
			aria-label={m.notes_sort()}
		>
			{#each choices as choice (choice.value)}
				<MenuRadioItem value={choice.value} data-value={choice.value} closeOnSelect>
					{choice.label()}
					<MenuItemIndicator keepMounted><Check aria-hidden="true" /></MenuItemIndicator>
				</MenuRadioItem>
			{/each}
		</MenuRadioGroup>
	</MenuContent>
</Menu>
<form
	bind:this={form}
	method="POST"
	action={`${resolve('/(notebook)/notes')}?/order`}
	use:kitEnhance={save}
	hidden
>
	<input bind:this={input} type="hidden" name="order" value={order} />
</form>
