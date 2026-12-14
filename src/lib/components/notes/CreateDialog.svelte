<script lang="ts">
	import X from '@lucide/svelte/icons/x';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogTitle
	} from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import type { FolderRef } from '#lib/notes/shared-folder.ts';
	import CreateForm from './CreateForm.svelte';

	interface Props {
		kind: 'note' | 'folder';
		open: boolean;
		/** Folders that accept new notes and folders; the top of the notebook is always offered. */
		folders: FolderRef[];
		/** The folder chosen when the dialog opens. */
		folder?: string;
	}

	let { kind, open = $bindable(false), folders, folder = '' }: Props = $props();
</script>

<Dialog bind:open>
	<DialogBackdrop />
	<!-- The content leaves the page when it closes: each opening starts a fresh form. -->
	<DialogContent initialFocus="[data-autofocus]" data-testid="create-{kind}-dialog">
		<DialogTitle>
			{kind === 'note' ? m.notes_new_note_title() : m.notes_new_folder_title()}
		</DialogTitle>
		<CreateForm {kind} {folders} {folder} close={() => (open = false)} />
		<DialogClose data-variant="icon" aria-label={m.common_close()}>
			<X aria-hidden="true" />
		</DialogClose>
	</DialogContent>
</Dialog>
