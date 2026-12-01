<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import RotateCcw from '@lucide/svelte/icons/rotate-ccw';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle,
		createConfirm
	} from '@ui-sdk/svelte/alert-dialog';
	import type { DialogContentState } from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import { formatDateTime } from '#lib/format.ts';
	import { noteName } from '#lib/notes/tree.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Card from '#lib/components/ui/Card.svelte';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const ask = createConfirm<Question>();
</script>

<svelte:head>
	<title>{m.trash_title()} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<div class="flex flex-col gap-8">
	<header class="flex flex-col gap-3">
		<h1 class="text-4xl sm:text-5xl">{m.trash_title()}</h1>
		<p class="text-lg text-ink-soft">{m.trash_intro()}</p>
	</header>

	{#if form && 'limit' in form && form.limit}
		<Alert kind="error" data-testid="limit-alert">{m.limit_notes({ max: form.limit })}</Alert>
	{/if}
	{#if form && 'busy' in form && form.busy}
		<Alert kind="error" data-testid="busy-alert">{m.notes_action_busy()}</Alert>
	{/if}

	{#if data.trash.length === 0}
		<EmptyState title={m.trash_empty()} description={m.trash_empty_body()}>
			{#snippet icon()}<Trash2 aria-hidden="true" class="size-8" />{/snippet}
			<Button data-variant="secondary">
				{#snippet render({ props })}<a
						{...props}
						type={undefined}
						href={resolve('/(notebook)/notes')}
					>
						{m.notes_go()}
					</a>{/snippet}
			</Button>
		</EmptyState>
	{:else}
		<ul class="flex flex-col gap-4">
			{#each data.trash as item (item.id)}
				<Card
					as="li"
					class="flex flex-wrap items-center justify-between gap-4"
					data-testid="trash-item"
				>
					<div class="flex min-w-0 flex-col gap-1">
						<span class="text-xl font-semibold break-words">{noteName(item.path)}</span>
						<span class="break-words text-ink-soft">{item.path}</span>
						<span class="text-ink-muted">
							{m.trash_deleted({
								when: formatDateTime(item.deletedAt),
								who: item.byOther ? m.history_by_other() : (item.deletedBy ?? m.history_by_you())
							})}
						</span>
					</div>
					<div class="flex flex-wrap gap-2">
						<form method="POST" action="?/restore" use:enhance>
							<input type="hidden" name="id" value={item.id} />
							<Button type="submit" data-variant="secondary">
								<RotateCcw aria-hidden="true" class="size-5" />
								{m.trash_restore()}
							</Button>
						</form>
						<form
							method="POST"
							action="?/purge"
							use:enhance={askFirst(ask, {
								title: m.trash_purge_confirm_title(),
								description: m.trash_purge_confirm_body({ name: noteName(item.path) }),
								action: m.trash_purge(),
								danger: true
							})}
						>
							<input type="hidden" name="id" value={item.id} />
							<Button type="submit" data-variant="danger">{m.trash_purge()}</Button>
						</form>
					</div>
				</Card>
			{/each}
		</ul>
	{/if}
</div>

<AlertDialog controller={ask.controller}>
	<AlertDialogBackdrop />
	<AlertDialogContent data-testid="confirm-dialog">
		{#snippet children(state: DialogContentState<Question>)}
			<AlertDialogTitle>{state.payload?.title}</AlertDialogTitle>
			<AlertDialogDescription>{state.payload?.description}</AlertDialogDescription>
			<div class="flex flex-wrap gap-3">
				<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
				<AlertDialogClose
					value="confirm"
					data-variant={state.payload?.danger ? 'danger' : 'primary'}
				>
					{state.payload?.action}
				</AlertDialogClose>
			</div>
		{/snippet}
	</AlertDialogContent>
</AlertDialog>
