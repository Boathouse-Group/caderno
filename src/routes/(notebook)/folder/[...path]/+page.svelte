<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import type { Attachment } from 'svelte/attachments';
	import { bindHold } from '@ui-sdk/core';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import FileText from '@lucide/svelte/icons/file-text';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import FolderClosed from '@lucide/svelte/icons/folder-closed';
	import FolderPen from '@lucide/svelte/icons/folder-pen';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import X from '@lucide/svelte/icons/x';
	import {
		AlertDialog,
		AlertDialogBackdrop,
		AlertDialogClose,
		AlertDialogContent,
		AlertDialogDescription,
		AlertDialogTitle
	} from '@ui-sdk/svelte/alert-dialog';
	import {
		Dialog,
		DialogBackdrop,
		DialogClose,
		DialogContent,
		DialogDescription,
		DialogTitle
	} from '@ui-sdk/svelte/dialog';
	import { m } from '#lib/paraglide/messages.js';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { noteActionMessage } from '#lib/notes/actions.ts';
	import { dialogSubmit, type DialogFormState } from '#lib/notes/submit.ts';
	import { formatDateTime } from '#lib/format.ts';
	import { noteName } from '#lib/notes/tree.ts';
	import CreateDialog from '#lib/components/notes/CreateDialog.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import {
		Field,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import Share2 from '@lucide/svelte/icons/share-2';
	import { onMount, untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { newShareSchema } from '#lib/schemas/settings.ts';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';
	import type { ShareMessage } from './+page.server';

	let { data }: PageProps = $props();
	const name = $derived(data.path.split('/').at(-1) ?? data.path);

	let sharing = $state(false);
	/** Set once scripts run: until then a refused share shows its form in the page. */
	let hydrated = $state(false);
	onMount(() => (hydrated = true));

	const {
		form: shareData,
		errors: shareErrors,
		enhance: shareEnhance,
		submitting: shareSubmitting,
		message: shareMessage,
		reset: shareReset
	} = superForm<typeof data.shareForm.data, ShareMessage>(
		untrack(() => data.shareForm),
		{
			validators: zod4Client(newShareSchema),
			resetForm: true,
			onUpdated({ form }) {
				if (form.message?.kind === 'shared') sharing = false;
			}
		}
	);

	const shareError = (code: string | undefined) =>
		({
			self: m.sharing_error_self(),
			address: m.sharing_error_address(),
			private: m.sharing_error_private(),
			overlap: m.sharing_error_overlap(),
			exists: m.sharing_error_exists(),
			not_found: m.sharing_error_folder()
		})[code ?? ''] ?? (code ? m.sharing_error_folder() : null);

	/** The form in the page: asked for by `?share`, or after a refusal without scripts. */
	const shareInPage = $derived(
		data.canShare &&
			(data.shareInPage ||
				(!hydrated &&
					(Object.keys($shareErrors).length > 0 ||
						($shareMessage !== undefined && $shareMessage.kind !== 'shared'))))
	);

	function openShare(event: MouseEvent) {
		event.preventDefault();
		sharing = true;
	}

	let newNote = $state(false);
	let newFolder = $state(false);
	let renaming = $state(false);
	let deleting = $state(false);
	let newName = $state('');
	const renameForm = $state<DialogFormState>({ pending: false, error: null });
	const deleteForm = $state<DialogFormState>({ pending: false, error: null });
	/** Set after a rename: notes that moved with the folder, and notes whose links changed. */
	let renamed = $state<{ moved: number; links: number } | null>(null);
	const isEmpty = $derived(data.notes.length === 0 && data.subfolders.length === 0);

	function openRename() {
		newName = name;
		renameForm.error = null;
		renaming = true;
	}

	function openDelete() {
		deleteForm.error = null;
		deleting = true;
	}

	type Mark = 'private' | 'protected';
	type Own = NonNullable<typeof data.own>;

	/** What a mark says to assistants: the tooltip of its toggle, also shown by a long press. */
	const markHint = (flag: Mark) =>
		flag === 'private' ? m.settings_folders_private_intro() : m.settings_folders_protected_intro();

	let tips = $state<Record<Mark, boolean>>({ private: false, protected: false });

	function holdForHint(flag: Mark): Attachment<HTMLElement> {
		return (el) =>
			bindHold(el, {
				keys: [],
				onPress: ({ input }) => input === 'touch' || input === 'pen',
				onHold: () => {
					tips[flag] = true;
				}
			});
	}

	// The page stays mounted from one folder to the next, so this runs after every navigation.
	afterNavigate(({ from, to }) => {
		const params = page.url.searchParams;
		renamed = null;
		// Another folder: its own share form, with nothing said about the last one.
		if (from && from.url.pathname !== to?.url.pathname) {
			sharing = false;
			shareReset({ data: data.shareForm.data });
		}
		if (!params.has('moved')) return;
		renamed = {
			moved: Number(params.get('moved')) || 0,
			links: Number(params.get('links')) || 0
		};
		void replaceState(
			resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(data.path) }),
			page.state
		);
	});
</script>

<svelte:head>
	<title>{name} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<!-- Sharing this folder: an email and the access. The share waits for the person's answer. -->
{#snippet shareFields(inDialog: boolean)}
	{#if !inDialog}<p class="text-ink-soft">{m.sharing_intro()}</p>{/if}
	{#if $shareMessage?.kind === 'limit'}
		<Alert kind="error" data-testid="limit-alert">
			{m.limit_shared({ max: $shareMessage.max })}
		</Alert>
	{:else if $shareMessage?.kind === 'limited'}
		<Alert kind="error" data-testid="rate-limited">{m.rate_limited()}</Alert>
	{/if}
	{#if shareError($shareErrors.folderId?.[0])}
		<Alert kind="error" data-testid="share-folder-error">
			{shareError($shareErrors.folderId?.[0])}
		</Alert>
	{/if}
	<form method="POST" action="?/share" use:shareEnhance class="flex flex-col gap-6">
		<input type="hidden" name="folderId" value={data.shareForm.data.folderId} />
		<Field invalid={!!$shareErrors.email}>
			<FieldLabel>{m.sharing_email()}</FieldLabel>
			<FieldDescription>{m.sharing_email_hint()}</FieldDescription>
			<Input
				type="email"
				name="email"
				required
				autocomplete="off"
				class="max-w-field"
				data-autofocus
				bind:value={$shareData.email}
			/>
			{#if $shareErrors.email}
				<FieldError match>
					{shareError($shareErrors.email[0]) ?? m.login_email_invalid()}
				</FieldError>
			{/if}
		</Field>
		<FieldSet>
			<FieldLegend>{m.sharing_access()}</FieldLegend>
			<div class="grid max-w-choices gap-4 sm:grid-cols-2">
				<RadioCard
					name="access"
					value="read"
					title={m.sharing_access_read()}
					description={m.sharing_access_read_hint()}
					bind:group={$shareData.access}
				>
					{#snippet icon()}<BookOpen aria-hidden="true" class="size-5" />{/snippet}
				</RadioCard>
				<RadioCard
					name="access"
					value="write"
					title={m.sharing_access_write()}
					description={m.sharing_access_write_hint()}
					bind:group={$shareData.access}
				>
					{#snippet icon()}<PencilLine aria-hidden="true" class="size-5" />{/snippet}
				</RadioCard>
			</div>
		</FieldSet>
		<p class="text-ink-soft">{m.sharing_private_note()}</p>
		<div class="flex flex-wrap gap-3">
			<Button data-variant="primary" type="submit" disabled={$shareSubmitting}>
				{#if $shareSubmitting}<Spinner size="sm" decorative />{/if}
				{m.sharing_submit()}
			</Button>
			{#if inDialog}
				<DialogClose data-variant="secondary">{m.common_cancel()}</DialogClose>
			{/if}
		</div>
	</form>
{/snippet}

<!-- A mark of one's own folder: a submit button that reports its state, so it works before
     the page's scripts load. A mark set on a folder above shows as a badge instead. -->
{#snippet mark(own: Own, flag: Mark)}
	{@const set = flag === 'private' ? own.ownPrivate : own.ownProtected}
	{@const inherited = !set && (flag === 'private' ? own.isPrivate : own.isProtected)}
	{@const Icon = flag === 'private' ? EyeOff : ShieldCheck}
	{#if inherited}
		<Badge tone="outline" title={markHint(flag)} data-testid="folder-{flag}-inherited">
			<Icon aria-hidden="true" class="size-4" />
			{flag === 'private' ? m.folder_private_inherited() : m.folder_protected_inherited()}
		</Badge>
	{:else}
		<form method="POST" action="?/flag" use:enhance>
			<input type="hidden" name="folderId" value={own.id} />
			<input type="hidden" name="flag" value={flag} />
			<input type="hidden" name="value" value={set ? 'false' : 'true'} />
			<Tooltip type="description" bind:open={tips[flag]}>
				<TooltipTrigger data-variant="secondary" data-testid="folder-{flag}">
					{#snippet render({ props })}
						<button {...props} type="submit" aria-pressed={set} {@attach holdForHint(flag)}>
							<Icon aria-hidden="true" class="size-5 text-navy" />
							{flag === 'private' ? m.settings_folder_private() : m.settings_folder_protected()}
						</button>
					{/snippet}
				</TooltipTrigger>
				<TooltipContent side="bottom">{markHint(flag)}</TooltipContent>
			</Tooltip>
		</form>
	{/if}
{/snippet}

<div class="flex flex-col gap-8">
	<header class="flex flex-col gap-3">
		<p class="text-ink-muted">{data.path}</p>
		<h1 class="flex items-center gap-3 text-4xl break-words sm:text-5xl">
			<FolderClosed aria-hidden="true" class="size-10 shrink-0 text-navy" />
			{name}
		</h1>
		{#if data.shared}
			<div class="flex flex-wrap gap-2">
				<Badge tone="outline">{m.shared_by({ owner: data.shared.ownerName })}</Badge>
				<Badge tone={data.shared.access === 'write' ? 'navy' : 'sun'}>
					{data.shared.access === 'write' ? m.sharing_access_write() : m.sharing_access_read()}
				</Badge>
			</div>
		{/if}
		{#if data.canCreate || data.own}
			<div class="mt-2 flex flex-wrap gap-3">
				{#if data.canCreate}
					<Button
						data-variant="primary"
						onclick={() => (newNote = true)}
						data-testid="folder-new-note"
					>
						<FilePlus aria-hidden="true" class="size-5" />
						{m.notes_new_note_here()}
					</Button>
					<Button data-variant="secondary" onclick={() => (newFolder = true)}>
						<FolderPlus aria-hidden="true" class="size-5" />
						{m.notes_new_folder_here()}
					</Button>
				{/if}
				{#if data.canShare}
					<!-- A link to the form in the page without scripts; with them, a dialog. -->
					<Button data-variant="secondary" data-testid="folder-share">
						{#snippet render({ props })}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() -->
							<a
								{...props}
								type={undefined}
								href={`${resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(data.path) })}?share`}
								onclick={openShare}
							>
								<Share2 aria-hidden="true" class="size-5 text-navy" />
								{m.sharing_submit()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/snippet}
					</Button>
				{/if}
				{#if data.own}
					<div role="group" aria-label={m.folder_marks()} class="flex flex-wrap gap-3">
						{@render mark(data.own, 'private')}
						{@render mark(data.own, 'protected')}
					</div>
				{/if}
				{#if data.canChange}
					<Button data-variant="ghost" onclick={openRename} data-testid="folder-rename">
						<FolderPen aria-hidden="true" class="size-5" />
						{m.notes_rename_folder()}
					</Button>
					<Button data-variant="ghost" onclick={openDelete} data-testid="folder-delete">
						<Trash2 aria-hidden="true" class="size-5" />
						{m.notes_delete_folder()}
					</Button>
				{/if}
			</div>
		{/if}
	</header>

	{#if $shareMessage?.kind === 'shared'}
		<Alert kind="success" data-testid="share-done">
			{!$shareMessage.notified
				? m.sharing_done_quiet({ email: $shareMessage.email })
				: $shareMessage.hasAccount
					? m.sharing_done_existing({ email: $shareMessage.email })
					: m.sharing_done_invited({ email: $shareMessage.email })}
			{#snippet actions()}
				<a href={resolve('/settings/sharing')} class="font-semibold text-navy underline">
					{m.sharing_see_all()}
				</a>
			{/snippet}
		</Alert>
	{/if}

	{#if shareInPage && !sharing}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="share-in-page">
			<h2 class="flex items-center gap-3 text-2xl">
				<Share2 aria-hidden="true" class="size-6 text-navy" />
				{m.sharing_new_title()}
			</h2>
			{@render shareFields(false)}
		</Card>
	{/if}

	{#if renamed}
		<Alert kind="success" data-testid="folder-renamed">
			{m.notes_folder_renamed()}
			{#if renamed.links > 0}{m.notes_folder_renamed_links({ count: renamed.links })}{/if}
		</Alert>
	{/if}

	{#if data.subfolders.length === 0 && data.notes.length === 0}
		<EmptyState
			title={m.folder_empty()}
			description={data.canCreate ? m.folder_empty_body() : m.folder_empty_body_read()}
		>
			{#if data.canCreate}
				<Button data-variant="primary" onclick={() => (newNote = true)}>
					<FilePlus aria-hidden="true" class="size-5" />
					{m.notes_new_note_here()}
				</Button>
			{/if}
		</EmptyState>
	{:else}
		<ul class="flex flex-col gap-3" data-testid="folder-contents">
			{#each data.subfolders as sub (sub)}
				<li>
					<a
						href={resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(sub) })}
						class="flex items-center gap-3 rounded-control border border-line bg-surface p-4 hover:bg-wash sm:p-5"
					>
						<FolderClosed aria-hidden="true" class="size-6 text-navy" />
						<span class="text-xl font-semibold">{sub.split('/').at(-1)}</span>
					</a>
				</li>
			{/each}
			{#each data.notes as note (note.path)}
				<li>
					<a
						href={resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(note.path) })}
						class="flex flex-wrap items-center justify-between gap-3 rounded-control border border-line bg-surface p-4 hover:bg-wash sm:p-5"
						data-testid="note-link"
					>
						<span class="flex items-center gap-3 text-xl font-semibold">
							<FileText aria-hidden="true" class="size-6 text-navy" />
							{noteName(note.path)}
						</span>
						<span class="text-ink-muted">{formatDateTime(note.updatedAt)}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}
</div>

{#if data.canCreate}
	<CreateDialog kind="note" bind:open={newNote} folders={data.targets} folder={data.path} />
	<CreateDialog kind="folder" bind:open={newFolder} folders={data.targets} folder={data.path} />
{/if}

{#if data.canShare}
	<Dialog bind:open={sharing}>
		<DialogBackdrop />
		<DialogContent initialFocus="[data-autofocus]" data-testid="share-folder-dialog">
			<DialogTitle>{m.sharing_new_title()}</DialogTitle>
			<DialogDescription>{m.sharing_intro()}</DialogDescription>
			<div class="flex flex-col gap-6">{@render shareFields(true)}</div>
			<DialogClose data-variant="icon" aria-label={m.common_close()}>
				<X aria-hidden="true" />
			</DialogClose>
		</DialogContent>
	</Dialog>
{/if}

{#if data.canChange}
	<Dialog bind:open={renaming}>
		<DialogBackdrop />
		<DialogContent initialFocus="[data-autofocus]" data-testid="rename-folder-dialog">
			<DialogTitle>{m.notes_rename_folder_title()}</DialogTitle>
			<DialogDescription>{m.notes_rename_folder_body()}</DialogDescription>
			<form
				method="POST"
				action="?/rename"
				use:enhance={dialogSubmit(renameForm, () => (renaming = false))}
				class="flex flex-col gap-5"
			>
				{#if renameForm.error}
					<Alert kind="error">{noteActionMessage(renameForm.error, 'folder')}</Alert>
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
						bind:value={newName}
					/>
				</Field>
				<div class="flex flex-wrap gap-3">
					<Button data-variant="primary" type="submit" disabled={renameForm.pending}>
						{#if renameForm.pending}<Spinner size="sm" decorative />{/if}
						{m.common_save()}
					</Button>
					<DialogClose data-variant="secondary">{m.common_cancel()}</DialogClose>
				</div>
			</form>
			<DialogClose data-variant="icon" aria-label={m.common_close()}>
				<X aria-hidden="true" />
			</DialogClose>
		</DialogContent>
	</Dialog>

	<!-- A question that needs an answer: a tap outside leaves it open, Cancel takes the focus. -->
	<AlertDialog bind:open={deleting}>
		<AlertDialogBackdrop />
		<AlertDialogContent data-testid="delete-folder-dialog">
			<AlertDialogTitle>{m.notes_delete_folder_title()}</AlertDialogTitle>
			<AlertDialogDescription>
				{isEmpty
					? m.notes_delete_folder_empty({ name })
					: data.shared?.kind === 'team'
						? m.notes_delete_folder_body_team({ name })
						: data.shared
							? m.notes_delete_folder_body_share({ name })
							: m.notes_delete_folder_body({ name })}
			</AlertDialogDescription>
			<form
				method="POST"
				action="?/delete"
				use:enhance={dialogSubmit(deleteForm, () => (deleting = false))}
				class="flex flex-col gap-5"
			>
				{#if deleteForm.error}
					<Alert kind="error">{noteActionMessage(deleteForm.error, 'folder')}</Alert>
				{/if}
				<div class="flex flex-wrap gap-3">
					<Button type="submit" data-variant="danger" disabled={deleteForm.pending}>
						{#if deleteForm.pending}<Spinner size="sm" decorative />{/if}
						<Trash2 aria-hidden="true" class="size-5" />
						{m.notes_delete_folder()}
					</Button>
					<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
				</div>
			</form>
		</AlertDialogContent>
	</AlertDialog>
{/if}
