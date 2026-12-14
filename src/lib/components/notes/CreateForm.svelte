<script lang="ts">
	import { untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { DialogClose } from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { noteActionMessage } from '#lib/notes/actions.ts';
	import { dialogSubmit, type DialogFormState } from '#lib/notes/submit.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Field, FieldDescription, FieldLabel } from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectItemIndicator,
		SelectTrigger,
		SelectValue
	} from '@ui-sdk/svelte/select';
	import { folderItems } from '#lib/notes/folder-items.ts';
	import type { FolderRef } from '#lib/notes/shared-folder.ts';
	import Spinner from '#lib/components/ui/Spinner.svelte';

	interface Props {
		kind: 'note' | 'folder';
		folders: FolderRef[];
		/** The folder chosen at the start. */
		folder: string;
		/** Closes the dialog after a success. */
		close: () => void;
	}

	let { kind, folders, folder, close }: Props = $props();

	const form = $state<DialogFormState>({ pending: false, error: null });
	let name = $state('');
	let chosen = $state<string | null>(
		untrack(() => (folders.some((f) => f.path === folder) ? folder : ''))
	);
	const choices = $derived(folderItems(folders));
	const chosenId = $derived(folders.find((f) => f.path === chosen)?.id ?? '');

	const action = $derived(
		`${resolve('/(notebook)/notes')}?/${kind === 'note' ? 'createNote' : 'createFolder'}`
	);
</script>

<form method="POST" {action} use:enhance={dialogSubmit(form, close)} class="flex flex-col gap-5">
	{#if form.error}
		<Alert kind="error">{noteActionMessage(form.error, kind)}</Alert>
	{/if}
	<Field>
		<FieldLabel>{m.notes_item_name()}</FieldLabel>
		<FieldDescription>{m.notes_item_name_hint()}</FieldDescription>
		<Input
			name="name"
			required
			maxlength={200}
			autocomplete="off"
			data-autofocus
			bind:value={name}
		/>
	</Field>
	<Field>
		<FieldLabel>{kind === 'note' ? m.notes_item_folder() : m.notes_item_parent()}</FieldLabel>
		<Select name="folder" items={choices} bind:value={chosen}>
			<SelectTrigger>
				<SelectValue />
				<ChevronDown aria-hidden="true" />
			</SelectTrigger>
			<SelectContent>
				{#each choices as choice (choice.value)}
					<SelectItem value={choice.value}>
						{choice.label}
						<SelectItemIndicator><Check aria-hidden="true" /></SelectItemIndicator>
					</SelectItem>
				{/each}
			</SelectContent>
		</Select>
	</Field>
	<input type="hidden" name="folderId" value={chosenId} />
	<div class="flex flex-wrap gap-3">
		<Button data-variant="primary" type="submit" disabled={form.pending}>
			{#if form.pending}<Spinner size="sm" decorative />{/if}
			{kind === 'note' ? m.notes_new_note_create() : m.notes_new_folder_create()}
		</Button>
		<DialogClose data-variant="secondary">{m.common_cancel()}</DialogClose>
	</div>
</form>
