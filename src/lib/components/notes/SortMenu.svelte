<!--
@component
The order of the notes sidebar (decision 0163): an icon button, as tall as the search field beside
it, that opens a menu with two groups of choices, the order and where the folders go, the ones in
use checked. A choice posts to the notebook's `order` action, which saves that choice alone on the
account, and the sidebar loads again. The save is an idempotent upsert and the list on screen can
be older than the account, so a choice made while no save runs is always posted. The check marks
follow the list on screen and never the choice, so a save that fails leaves all as it was and sets
`failed`, which goes away at the next choice and when the order on screen changes. Choices made
while a save runs are kept, the last of each group. When that save ends, one post carries those it
did not send, or, if it failed, all of them and the ones it lost. The menu needs scripts, so
without them the button does not show.
-->
<script lang="ts">
	import {
		Menu,
		MenuContent,
		MenuItemIndicator,
		MenuRadioGroup,
		MenuRadioItem,
		MenuSeparator,
		MenuTrigger
	} from '@ui-sdk/svelte/menu';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import ArrowDownUp from '@lucide/svelte/icons/arrow-down-up';
	import Check from '@lucide/svelte/icons/check';
	import { flushSync, untrack } from 'svelte';
	import { enhance as kitEnhance, type SubmitFunction } from '$app/forms';
	import { invalidate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { holdForTooltip } from '#lib/components/ui/hold-for-tooltip.ts';
	import type { FolderPosition, NoteOrder, TreeOrder } from '#lib/notes/order.ts';
	import { NOTEBOOK_DEPENDENCY } from '#lib/notes/refresh.ts';
	import { m } from '#lib/paraglide/messages.js';

	interface Props {
		/** The order of the list on screen. */
		order: NoteOrder;
		/** Where its folders are. */
		folderPosition: FolderPosition;
		/** The last choice was not saved. */
		failed?: boolean;
	}

	let { order, folderPosition, failed = $bindable(false) }: Props = $props();

	type Choice = Partial<TreeOrder>;

	const groups = $derived([
		{
			name: 'order',
			label: m.notes_sort,
			value: order,
			choices: [
				{ value: 'name', label: m.notes_sort_name },
				{ value: 'changed', label: m.notes_sort_changed },
				{ value: 'created', label: m.notes_sort_created }
			]
		},
		{
			name: 'folderPosition',
			label: m.notes_folder_position,
			value: folderPosition,
			choices: [
				{ value: 'first', label: m.notes_folder_position_first },
				{ value: 'last', label: m.notes_folder_position_last },
				{ value: 'mixed', label: m.notes_folder_position_mixed }
			]
		}
	]);

	let form = $state<HTMLFormElement>();
	/** What the running save sent, or the last one: the form's fields. */
	let sent = $state.raw<Choice>({});
	let saving = false;
	/** The last choice of each group made while a save runs. */
	let queued: Choice = {};
	/** Shown by a long press: touch screens have no hover. */
	let tip = $state(false);

	// A new order on screen makes the message about an earlier save stale. A refresh that brings the
	// same one does not: the derived value changes only with the order.
	const onScreen = $derived(`${order} ${folderPosition}`);
	$effect(() => {
		void onScreen;
		untrack(() => (failed = false));
	});

	function post(choice: Choice) {
		flushSync(() => (sent = choice));
		form?.requestSubmit();
	}

	function choose(group: string, value: string) {
		const choice: Choice = { [group]: value };
		failed = false;
		if (saving) queued = { ...queued, ...choice };
		else post(choice);
	}

	// Choosing the item that is checked changes no value, so its group says nothing; the press
	// that closes the menu names the item.
	function onOpenChange(open: boolean, details: { reason: string; event?: Event }) {
		if (open || details.reason !== 'item-press') return;
		const item = (details.event?.target as Element | null)?.closest<HTMLElement>(
			'[role="menuitemradio"]'
		);
		const group = groups.find(({ name }) => name === item?.dataset.group);
		if (group && item?.dataset.value === group.value) choose(group.name, group.value);
	}

	const save: SubmitFunction = () => {
		saving = true;
		failed = false;
		return async ({ result }) => {
			const ok = result.type === 'success';
			try {
				if (ok) await invalidate(NOTEBOOK_DEPENDENCY);
				else failed = true;
			} catch {
				failed = true;
			}
			saving = false;
			const waiting = Object.entries(queued);
			queued = {};
			const left = ok
				? waiting.filter(([group, value]) => value !== sent[group as keyof Choice])
				: waiting;
			if (left.length > 0) post({ ...(!ok && sent), ...Object.fromEntries(left) });
		};
	};
</script>

<Menu {onOpenChange}>
	<Tooltip type="label" bind:open={tip}>
		<TooltipTrigger aria-label={m.notes_sort()}>
			{#snippet render({ props })}
				<!-- In a row it stretches to the height of the search field, which is 44 px or a little more. -->
				<MenuTrigger
					{...props}
					data-variant="secondary"
					data-size="icon"
					data-testid="notes-sort"
					class="h-auto min-h-11 w-11 cursor-pointer text-navy data-open:bg-wash noscript:hidden"
					{@attach holdForTooltip(() => {
						tip = true;
					})}
				>
					<ArrowDownUp aria-hidden="true" />
				</MenuTrigger>
			{/snippet}
		</TooltipTrigger>
		<TooltipContent side="bottom">{m.notes_sort()}</TooltipContent>
	</Tooltip>
	<MenuContent align="end" sideOffset={4} aria-label={m.notes_sort()}>
		{#each groups as group, i (group.name)}
			{#if i > 0}<MenuSeparator />{/if}
			<MenuRadioGroup
				bind:value={() => group.value, () => {}}
				onValueChange={(value) => choose(group.name, value)}
				aria-label={group.label()}
			>
				{#each group.choices as choice (choice.value)}
					<MenuRadioItem
						value={choice.value}
						data-group={group.name}
						data-value={choice.value}
						closeOnSelect
					>
						{choice.label()}
						<MenuItemIndicator keepMounted><Check aria-hidden="true" /></MenuItemIndicator>
					</MenuRadioItem>
				{/each}
			</MenuRadioGroup>
		{/each}
	</MenuContent>
</Menu>
<form
	bind:this={form}
	method="POST"
	action={`${resolve('/(notebook)/notes')}?/order`}
	use:kitEnhance={save}
	hidden
>
	{#each Object.entries(sent) as [name, value] (name)}
		<input type="hidden" {name} {value} />
	{/each}
</form>
