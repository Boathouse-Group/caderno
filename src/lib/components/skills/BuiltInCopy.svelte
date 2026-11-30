<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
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
	import { Button } from '@ui-sdk/svelte/button';
	import { m } from '#lib/paraglide/messages.js';
	import { askFirst, type Question } from '#lib/confirm.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';

	interface Props {
		/** The built-in skill this note replaces. */
		name: string;
		/** The shipped text changed since the copy was made. */
		newerDefault: boolean;
		/** The person may change the note, so "Back to the default" is offered. */
		canChange: boolean;
	}

	let { name, newerDefault, canChange }: Props = $props();

	const ask = createConfirm<Question>();
</script>

<!-- A copy of a built-in skill: it replaces the built-in one for every assistant. -->
<section class="flex flex-col gap-4 print:hidden" data-testid="built-in-copy">
	{#if newerDefault}
		<Alert kind="info" data-testid="base-skill-newer">{m.skills_base_newer()}</Alert>
	{/if}
	<div class="flex flex-wrap items-center gap-3">
		<Badge tone="navy">{m.skills_base_edited()}</Badge>
		<Button data-variant="secondary">
			{#snippet render({ props })}
				<a {...props} type={undefined} href={resolve('/(notebook)/skills/[name]', { name })}>
					{m.skills_base_read_default()}
				</a>
			{/snippet}
		</Button>
		{#if canChange}
			<!-- Without scripts the form posts straight away; the copy can be restored from the bin. -->
			<form
				method="POST"
				action="?/resetDefault"
				use:enhance={askFirst(ask, {
					title: m.skills_base_reset_confirm_title({ name }),
					description: m.skills_base_reset_confirm_body(),
					action: m.skills_base_reset(),
					danger: true
				})}
			>
				<Button type="submit" data-variant="ghost" data-testid="built-in-copy-reset">
					{m.skills_base_reset()}
				</Button>
			</form>
		{/if}
	</div>
</section>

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
