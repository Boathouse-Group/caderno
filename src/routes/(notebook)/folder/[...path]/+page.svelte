<script lang="ts">
	import { enhance } from '$app/forms';
	import { afterNavigate, replaceState } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import { holdForTooltip } from '#lib/components/ui/hold-for-tooltip.ts';
	import EyeOff from '@lucide/svelte/icons/eye-off';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import FolderClosed from '@lucide/svelte/icons/folder-closed';
	import FolderInput from '@lucide/svelte/icons/folder-input';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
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
	import { folderItems } from '#lib/notes/folder-items.ts';
	import {
		heldWarningsKey,
		moveWarningKey,
		moveWarningTexts,
		quotedNames
	} from '#lib/notes/folder-move.ts';
	import { dialogSubmit, type DialogFormState } from '#lib/notes/submit.ts';
	import { formatDateTime } from '#lib/format.ts';
	import { folderOf, noteName } from '#lib/notes/tree.ts';
	import CreateDialog from '#lib/components/notes/CreateDialog.svelte';
	import NoteIcon from '#lib/components/notes/NoteIcon.svelte';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
	import { folderName, readablePath } from '#lib/notes/mount-path.ts';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import EmptyState from '#lib/components/ui/EmptyState.svelte';
	import {
		Field,
		FieldControl,
		FieldDescription,
		FieldError,
		FieldLabel,
		FieldLegend,
		FieldSet
	} from '@ui-sdk/svelte/field';
	import { Input } from '@ui-sdk/svelte/input';
	import {
		Select,
		SelectContent,
		SelectItem,
		SelectItemIndicator,
		SelectTrigger,
		SelectValue
	} from '@ui-sdk/svelte/select';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import RadioCard from '#lib/components/ui/RadioCard.svelte';
	import BookOpen from '@lucide/svelte/icons/book-open';
	import PencilLine from '@lucide/svelte/icons/pencil-line';
	import Share2 from '@lucide/svelte/icons/share-2';
	import NewSkillForm from '#lib/components/skills/NewSkillForm.svelte';
	import SkillIcon from '#lib/components/skills/SkillIcon.svelte';
	import { onMount, untrack } from 'svelte';
	import { superForm } from 'sveltekit-superforms';
	import { zod4Client } from 'sveltekit-superforms/adapters';
	import { newShareSchema } from '#lib/schemas/settings.ts';
	import Card from '#lib/components/ui/Card.svelte';
	import type { PageProps } from './$types';
	import type { DeleteFailure, MoveFailure, ShareMessage } from './+page.server';

	let { data, form }: PageProps = $props();
	const name = $derived(folderName(data.path));
	/** Set on a shared folder itself and on the team space: their folders inside look like any other. */
	const mountKind = $derived(data.shared?.root === data.path ? data.shared.kind : null);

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
	} = superForm<typeof data.share.form.data, ShareMessage>(
		untrack(() => data.share.form),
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
			not_found: m.sharing_error_folder(),
			busy: m.notes_action_busy()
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
	let moving = $state(false);
	let deleting = $state(false);
	/** A delete posted without scripts that came back refused or with warnings to confirm. */
	const deleteFailure = $derived(form && 'deleting' in form ? (form as DeleteFailure) : null);
	const deleteForm = $state<DialogFormState>({
		pending: false,
		error: untrack(() => deleteFailure?.error ?? null)
	});
	/** The form in the page: asked for by `?delete`, or after such an answer. */
	const deleteInPage = $derived(
		data.canChange && (data.deleteInPage || (!hydrated && deleteFailure !== null))
	);
	const isEmpty = $derived(data.notes.length === 0 && data.subfolders.length === 0);
	/** The folder has no note of the person's at any depth, only folders shared with them. */
	const holdsOnlyShares = $derived(!data.hasNotes && data.heldShares.length > 0);
	const heldNames = $derived(quotedNames(data.heldShares.map((held) => held.name)));
	const deleteBody = $derived.by(() => {
		if (isEmpty) return m.notes_delete_folder_empty({ name });
		if (data.shared?.kind === 'team') return m.notes_delete_folder_body_team({ name });
		if (data.shared) return m.notes_delete_folder_body_share({ name });
		return holdsOnlyShares
			? m.notes_delete_folder_only_held({ name })
			: m.notes_delete_folder_body({ name });
	});
	/** The root Skills folder always lists the built-in skills the person has no copy of. */
	const builtIn = $derived(data.skills?.builtIn ?? []);

	/** A folder shared with the person, with somewhere to go or not. */
	const isShareRoot = $derived(data.canPlace || data.noPlace !== null);
	const canMove = $derived(data.canChange || isShareRoot);
	/** A move posted without scripts that came back refused or with warnings to confirm. */
	const moveFailure = $derived(form && 'move' in form ? (form as MoveFailure) : null);
	const currentParent = $derived(folderOf(data.path));
	let moveName = $state(untrack(() => moveFailure?.move.name ?? name));
	let moveParent = $state<string | null>(untrack(() => moveFailure?.move.parent ?? currentParent));
	const moveForm = $state<DialogFormState>({
		pending: false,
		error: untrack(() => moveFailure?.error ?? null)
	});
	const moveChoices = $derived(
		folderItems(
			data.moveParents.filter((p) => p !== '').map((path) => ({ path })),
			data.moveParents.includes('')
		)
	);
	/** What the chosen place changes for others, said before the person saves. */
	const moveWarnings = $derived(
		(moveParent ?? '') === currentParent ? undefined : data.moveWarnings[moveParent ?? '']
	);
	/** The form in the page: asked for by `?move`, or after a refusal or warnings without scripts. */
	const moveInPage = $derived(canMove && (data.moveInPage || (!hydrated && moveFailure !== null)));
	/** A folder shared with the person changes only its place, so no text here offers a new name. */
	const moveTexts = $derived(
		isShareRoot
			? {
					open: m.shared_move(),
					title: m.shared_move_title(),
					body:
						data.noPlace === 'no_folder'
							? m.shared_move_no_folder()
							: data.noPlace === 'named_skills'
								? m.shared_move_named_skills()
								: m.shared_move_body()
				}
			: {
					open: m.notes_rename(),
					title: m.notes_move_folder_title(),
					body: m.notes_rename_folder_body()
				}
	);

	/** Set after a rename or move: notes that moved with the folder, notes whose links changed. */
	type Renamed = { moved: number; links: number; place: boolean };
	const readRenamed = (params: Pick<URLSearchParams, 'has' | 'get'>): Renamed | null =>
		params.has('moved')
			? {
					moved: Number(params.get('moved')) || 0,
					links: Number(params.get('links')) || 0,
					place: params.has('place')
				}
			: null;
	let renamed = $state<Renamed | null>(readRenamed(page.url.searchParams));

	function openMove(event: MouseEvent) {
		event.preventDefault();
		moveName = name;
		moveParent = currentParent;
		moveForm.error = null;
		moving = true;
	}

	function openDelete(event: MouseEvent) {
		event.preventDefault();
		deleteForm.error = null;
		deleting = true;
	}

	/** Why a mark was refused: the folder keeps the marks it has. */
	const markError = $derived(form && 'markError' in form ? form.markError : null);

	type Mark = 'private' | 'protected';
	type Own = NonNullable<typeof data.own>;

	/** What a mark says to assistants: the tooltip of its toggle, also shown by a long press. */
	const markHint = (flag: Mark) =>
		flag === 'private' ? m.settings_folders_private_intro() : m.settings_folders_protected_intro();

	let tips = $state<Record<Mark, boolean>>({ private: false, protected: false });

	const holdForHint = (flag: Mark) =>
		holdForTooltip(() => {
			tips[flag] = true;
		});

	// The page stays mounted from one folder to the next, so this runs after every navigation.
	afterNavigate(({ from, to }) => {
		// Another folder: its own share form, with nothing said about the last one.
		if (from && from.url.pathname !== to?.url.pathname) {
			sharing = false;
			shareReset({ data: data.share.form.data });
			moveName = name;
			moveParent = currentParent;
			moveForm.error = null;
		}
		renamed = readRenamed(page.url.searchParams);
		if (!renamed) return;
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
		<input type="hidden" name="folderId" value={data.share.form.data.folderId} />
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

<!-- Renaming or moving this folder: a name and the folder it goes in, or only the folder for one
     shared with the person. In the dialog the choice is a ui-sdk Select; in the page a native
     select, so the form posts before scripts load. -->
{#snippet moveFields(inDialog: boolean)}
	<form
		method="POST"
		action="?/rename"
		use:enhance={dialogSubmit(moveForm, () => (moving = false))}
		class="flex flex-col gap-5"
		data-testid="move-folder-form"
	>
		<input type="hidden" name="folderId" value={data.id} />
		{#if moveForm.error}
			<Alert kind="error">
				{noteActionMessage(moveForm.error, data.canPlace ? 'share' : 'folder')}
			</Alert>
		{/if}
		{#if !data.canPlace}
			<Field>
				<FieldLabel>{m.notes_item_name()}</FieldLabel>
				<FieldDescription>{m.notes_item_name_hint()}</FieldDescription>
				<Input
					name="name"
					required
					maxlength={200}
					autocomplete="off"
					class={inDialog ? undefined : 'max-w-field'}
					data-autofocus
					bind:value={moveName}
				/>
			</Field>
		{/if}
		<Field>
			<FieldLabel>{m.notes_item_parent()}</FieldLabel>
			{#if inDialog}
				<Select name="parent" items={moveChoices} bind:value={moveParent}>
					<SelectTrigger data-autofocus={data.canPlace ? '' : undefined}>
						<SelectValue />
						<ChevronDown aria-hidden="true" />
					</SelectTrigger>
					<SelectContent>
						{#each moveChoices as choice (choice.value)}
							<SelectItem value={choice.value}>
								{choice.label}
								<SelectItemIndicator><Check aria-hidden="true" /></SelectItemIndicator>
							</SelectItem>
						{/each}
					</SelectContent>
				</Select>
			{:else}
				<FieldControl>
					{#snippet render({ props })}
						<select {...props} name="parent" class="max-w-field" bind:value={moveParent}>
							{#each moveChoices as choice (choice.value)}
								<option value={choice.value}>{choice.label}</option>
							{/each}
						</select>
					{/snippet}
				</FieldControl>
			{/if}
		</Field>
		{#each moveWarningTexts(moveWarnings) as warning (warning.id)}
			<Alert data-testid="move-warning-{warning.id}">{warning.text}</Alert>
		{/each}
		<!-- The warnings shown here; the server moves the folder only when they still hold. -->
		<input type="hidden" name="confirm" value={moveWarningKey(moveWarnings)} />
		<div class="flex flex-wrap gap-3">
			<Button data-variant="primary" type="submit" disabled={moveForm.pending}>
				{#if moveForm.pending}<Spinner size="sm" decorative />{/if}
				{m.common_save()}
			</Button>
			{#if inDialog}
				<DialogClose data-variant="secondary">{m.common_cancel()}</DialogClose>
			{/if}
		</div>
	</form>
{/snippet}

<!-- What a delete of this folder does, with what it changes for each shared folder in it. -->
{#snippet deleteText()}
	{deleteBody}
	{#if data.heldShares.length > 0}
		{m.notes_delete_folder_held({ count: data.heldShares.length, names: heldNames })}
	{/if}
	{#each data.heldShares as held, i (i)}
		{@const warnings = moveWarningTexts(held.warnings)}
		{#if warnings.length > 0}
			<Alert title={held.name} class="mt-4" data-testid="delete-warning">
				{#each warnings as { id, text } (id)}<p>{text}</p>{/each}
			</Alert>
		{/if}
	{/each}
{/snippet}

{#snippet deleteFields(inDialog: boolean)}
	<form
		method="POST"
		action="?/delete"
		use:enhance={dialogSubmit(deleteForm, () => (deleting = false))}
		class="flex flex-col gap-5"
	>
		<input type="hidden" name="folderId" value={data.id} />
		{#if deleteForm.error}
			<Alert kind="error">{noteActionMessage(deleteForm.error, 'folder')}</Alert>
		{/if}
		<!-- The warnings shown here; the server deletes the folder only when they still hold. -->
		<input type="hidden" name="confirm" value={heldWarningsKey(data.heldShares)} />
		<div class="flex flex-wrap gap-3">
			<Button type="submit" data-variant="danger" disabled={deleteForm.pending}>
				{#if deleteForm.pending}<Spinner size="sm" decorative />{/if}
				<Trash2 aria-hidden="true" class="size-5" />
				{m.notes_delete_folder()}
			</Button>
			{#if inDialog}
				<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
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
		<p class="text-ink-muted" data-testid="folder-path">{readablePath(data.path)}</p>
		<h1 class="flex items-center gap-3 text-4xl break-words sm:text-5xl">
			{#if mountKind}
				<!-- The badges below say whose folder it is. -->
				<SharedFolderIcon kind={mountKind} decorative class="size-10 shrink-0 text-navy" />
			{:else}
				<FolderClosed aria-hidden="true" class="size-10 shrink-0 text-navy" />
			{/if}
			{name}
		</h1>
		{#if data.skills || data.newSkill}
			<p class="max-w-[68ch] text-lg text-ink-soft">{m.skills_intro()}</p>
		{/if}
		{#if data.shared}
			<div class="flex flex-wrap gap-2">
				<Badge tone="outline">{m.shared_by({ owner: data.shared.ownerName })}</Badge>
				<Badge tone={data.shared.access === 'write' ? 'navy' : 'sun'}>
					{data.shared.access === 'write' ? m.sharing_access_write() : m.sharing_access_read()}
				</Badge>
			</div>
		{/if}
		{#if data.canCreate || data.own || canMove}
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
				{#if canMove}
					<!-- A link to the form in the page without scripts; with them, a dialog. -->
					<Button data-variant="ghost" data-testid="folder-rename">
						{#snippet render({ props })}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() -->
							<a
								{...props}
								type={undefined}
								href={`${resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(data.path) })}?move`}
								onclick={openMove}
							>
								<FolderInput aria-hidden="true" class="size-5" />
								{moveTexts.open}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/snippet}
					</Button>
				{/if}
				{#if data.canChange}
					<!-- A link to the form in the page without scripts; with them, a dialog. -->
					<Button data-variant="ghost" data-testid="folder-delete">
						{#snippet render({ props })}
							<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() -->
							<a
								{...props}
								type={undefined}
								href={`${resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(data.path) })}?delete`}
								onclick={openDelete}
							>
								<Trash2 aria-hidden="true" class="size-5" />
								{m.notes_delete_folder()}
							</a>
							<!-- eslint-enable svelte/no-navigation-without-resolve -->
						{/snippet}
					</Button>
				{/if}
			</div>
		{/if}
	</header>

	{#if markError}
		<Alert kind="error" data-testid="mark-refused">{noteActionMessage(markError, 'folder')}</Alert>
	{/if}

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

	{#if moveInPage && !moving}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="move-in-page">
			<h2 class="flex items-center gap-3 text-2xl">
				<FolderInput aria-hidden="true" class="size-6 text-navy" />
				{moveTexts.title}
			</h2>
			<p class="text-ink-soft">{moveTexts.body}</p>
			{#if data.noPlace === null}{@render moveFields(false)}{/if}
		</Card>
	{/if}

	{#if deleteInPage && !deleting}
		<Card padding="lg" class="flex flex-col gap-6" data-testid="delete-in-page">
			<h2 class="flex items-center gap-3 text-2xl">
				<Trash2 aria-hidden="true" class="size-6 text-navy" />
				{m.notes_delete_folder_title()}
			</h2>
			<div class="text-ink-soft">{@render deleteText()}</div>
			{@render deleteFields(false)}
		</Card>
	{/if}

	{#if renamed}
		<Alert kind="success" data-testid="folder-renamed">
			{renamed.place ? m.notes_folder_moved() : m.notes_folder_renamed()}
			{#if renamed.links > 0}{m.notes_folder_renamed_links({ count: renamed.links })}{/if}
		</Alert>
	{/if}

	{#if isEmpty && builtIn.length === 0}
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
			{#each data.subfolders as sub (sub.path)}
				<li>
					<a
						href={resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(sub.path) })}
						class="flex items-center gap-3 rounded-control border border-line bg-surface p-4 hover:bg-wash sm:p-5"
						data-testid="subfolder-link"
					>
						{#if sub.shared?.root === sub.path}
							<SharedFolderIcon kind={sub.shared.kind} class="size-6 shrink-0 text-navy" />
						{:else}
							<FolderClosed aria-hidden="true" class="size-6 shrink-0 text-navy" />
						{/if}
						<span class="text-xl font-semibold">{folderName(sub.path)}</span>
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
						<span class="flex flex-wrap items-center gap-3 text-xl font-semibold">
							<NoteIcon path={note.path} class="size-6 text-navy" />
							{noteName(note.path)}
							{#if data.skills?.copies[note.path]}
								<Badge tone="navy">{m.skills_base_edited()}</Badge>
							{/if}
						</span>
						<span class="text-ink-muted">{formatDateTime(note.updatedAt)}</span>
					</a>
				</li>
			{/each}
			{#each builtIn as skill (skill.name)}
				<li>
					<a
						href={resolve('/(notebook)/skills/[name]', { name: skill.name })}
						class="flex flex-col gap-1 rounded-control border border-line bg-surface p-4 hover:bg-wash sm:p-5"
						data-testid="built-in-skill-link"
					>
						<span class="flex flex-wrap items-center gap-3 text-xl font-semibold">
							<SkillIcon class="size-6 text-navy" />
							{skill.name}
							<Badge tone="outline">{m.skills_built_in()}</Badge>
						</span>
						<span class="text-ink-soft">{skill.description}</span>
					</a>
				</li>
			{/each}
		</ul>
	{/if}

	{#if data.newSkill}
		<NewSkillForm data={data.newSkill.form} />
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

{#if canMove}
	<Dialog bind:open={moving}>
		<DialogBackdrop />
		<DialogContent initialFocus="[data-autofocus]" data-testid="rename-folder-dialog">
			<DialogTitle>{moveTexts.title}</DialogTitle>
			<DialogDescription>{moveTexts.body}</DialogDescription>
			{#if data.noPlace === null}{@render moveFields(true)}{/if}
			<DialogClose data-variant="icon" aria-label={m.common_close()}>
				<X aria-hidden="true" />
			</DialogClose>
		</DialogContent>
	</Dialog>
{/if}

{#if data.canChange}
	<!-- A question that needs an answer: a tap outside leaves it open, Cancel takes the focus. -->
	<AlertDialog bind:open={deleting}>
		<AlertDialogBackdrop />
		<AlertDialogContent data-testid="delete-folder-dialog">
			<AlertDialogTitle>{m.notes_delete_folder_title()}</AlertDialogTitle>
			<!-- The warnings are in the description, so a screen reader says them as the dialog opens. -->
			<AlertDialogDescription>
				{#snippet render({ props })}
					<div {...props}>{@render deleteText()}</div>
				{/snippet}
			</AlertDialogDescription>
			{@render deleteFields(true)}
		</AlertDialogContent>
	</AlertDialog>
{/if}
