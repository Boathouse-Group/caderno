<script lang="ts">
	import { onMount, untrack, type Component } from 'svelte';
	import { Tooltip, TooltipContent, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import { superForm } from 'sveltekit-superforms';
	import type { Infer } from 'sveltekit-superforms';
	import { invalidate, invalidateAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import FolderInput from '@lucide/svelte/icons/folder-input';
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
		DialogTitle
	} from '@ui-sdk/svelte/dialog';
	import { holdForTooltip } from '#lib/components/ui/hold-for-tooltip.ts';
	import { noteActionMessage } from '#lib/notes/actions.ts';
	import { MAX_NOTE_KB } from '#lib/notes/limits.ts';
	import { useNoteWatch } from '#lib/notes/note-watch.ts';
	import { NOTE_DEPENDENCY, noteChanged, type NoteAt } from '#lib/notes/refresh.ts';
	import { dialogSubmit, type DialogFormState } from '#lib/notes/submit.ts';
	import { folderOf, noteName } from '#lib/notes/tree.ts';
	import { folderItems } from '#lib/notes/folder-items.ts';
	import { folderName, readablePath } from '#lib/notes/mount-path.ts';
	import SharedFolderIcon from '#lib/components/notes/SharedFolderIcon.svelte';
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
	import Check from '@lucide/svelte/icons/check';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import ChevronRight from '@lucide/svelte/icons/chevron-right';
	import Pencil from '@lucide/svelte/icons/pencil';
	import ShieldCheck from '@lucide/svelte/icons/shield-check';
	import Star from '@lucide/svelte/icons/star';
	import History from '@lucide/svelte/icons/history';
	import Download from '@lucide/svelte/icons/download';
	import Printer from '@lucide/svelte/icons/printer';
	import { resolve } from '$app/paths';
	import { encodeNotePath } from '#lib/notes/href.ts';
	import { enhance as kitEnhance } from '$app/forms';
	import { m } from '#lib/paraglide/messages.js';
	import type { MessagePart } from '#lib/paraglide/runtime.js';
	import type { NoteActionError } from '#lib/notes/actions.ts';
	import { formatDateTime } from '#lib/format.ts';
	import type { noteEditSchema, NoteSaveMessage } from '#lib/schemas/notes.ts';
	import type { EditorView } from '@codemirror/view';
	import { hasFrontMatter } from '#lib/editor/front-matter.ts';
	import { leftOutTitle, startsWithTitle } from '#lib/editor/lead-title.ts';
	import NoteEditor from '#lib/components/notes/NoteEditor.svelte';
	import NoteBody from '#lib/components/notes/NoteBody.svelte';
	import NoteOutline from '#lib/components/notes/NoteOutline.svelte';
	import NoteSizeButtons from '#lib/components/notes/NoteSizeButtons.svelte';
	import Alert from '#lib/components/ui/Alert.svelte';
	import Badge from '#lib/components/ui/Badge.svelte';
	import { Button } from '@ui-sdk/svelte/button';
	import Spinner from '#lib/components/ui/Spinner.svelte';
	import BuiltInCopy from '#lib/components/skills/BuiltInCopy.svelte';
	import type { PageProps } from './$types';

	let { data, params }: PageProps = $props();

	const note = $derived(data.note);
	/** The paths of the folders above the note, from the top. */
	const folders = $derived(
		note.path
			.split('/')
			.slice(0, -1)
			.map((_, i, names) => names.slice(0, i + 1).join('/'))
	);
	const protectedByFolder = $derived(
		data.folders.some((f) => f.path === folderOf(note.path) && f.isProtected)
	);
	let editing = $state(false);
	/** What the outline reads: the note as the reader shows it, and the editor while it is open. */
	let reader = $state<HTMLElement>();
	let placed = $state(0);
	/**
	 * The notebook view's checks found the note gone from here: moved or deleted elsewhere. A save
	 * that finds it gone (`$message`) shows the same notice.
	 */
	let gone = $state(false);

	// A note inside a mount only moves inside that mount.
	const mountRoot = $derived(note.mountRoot);
	const mountKind = $derived(
		mountRoot
			? (data.folders.find((f) => f.path === mountRoot)?.shared?.kind ?? 'share')
			: undefined
	);
	// Every choice is in the note's own notebook or in its mount, so none says whose it is.
	const moveChoices = $derived(
		folderItems(
			data.targets
				.filter((t) => (mountRoot ? t.shared?.root === mountRoot : !t.shared))
				.map(({ path }) => ({ path })),
			!mountRoot
		)
	);
	let renaming = $state(false);
	let deleting = $state(false);
	const renameForm = $state<DialogFormState>({ pending: false, error: null });
	const deleteForm = $state<DialogFormState>({ pending: false, error: null });
	let newName = $state('');
	let newFolder = $state<string | null>('');
	/** Set after a move: how many notes had their links updated. */
	let movedLinks = $state<number | null>(null);

	/**
	 * The note's actions: one row of icon buttons, each named by its tooltip. Edit comes first and
	 * is the primary one. A link has `href`; protect submits the form outside the row.
	 */
	interface NoteAction {
		id: string;
		label: string;
		icon: Component;
		href?: string;
		reload?: boolean;
		onclick?: () => void;
		form?: string;
		pressed?: boolean;
		/**
		 * A toggle whose icon shows its state, filled when on (the favourite star): its frame stays
		 * the same in both states.
		 */
		filled?: boolean;
		variant?: 'primary' | 'ghost';
		tone?: string;
		/** A short explanation under the name in the tooltip, which then describes the button. */
		hint?: string;
	}

	const historyHref = $derived(
		!note.shared
			? resolve('/history/[...path]', { path: encodeNotePath(note.path) })
			: note.teamHistoryPath
				? resolve('/settings/team/history/[...path]', {
						path: encodeNotePath(note.teamHistoryPath)
					})
				: null
	);

	const offered: (NoteAction | false | null)[] = $derived([
		note.canChange && {
			id: 'edit',
			label: m.notes_edit(),
			icon: Pencil,
			onclick: startEditing,
			variant: 'primary' as const
		},
		{
			id: 'favourite',
			label: m.notes_favourite(),
			icon: Star,
			form: 'note-favourite-form',
			pressed: note.favourite,
			filled: true
		},
		!note.shared &&
			!protectedByFolder && {
				id: 'protect',
				label: m.notes_protect(),
				icon: ShieldCheck,
				form: 'note-protect-form',
				pressed: note.isProtected,
				hint: m.notes_protect_hint()
			},
		historyHref && { id: 'history', label: m.history_open(), icon: History, href: historyHref },
		{
			id: 'download',
			label: m.notes_download(),
			icon: Download,
			href: resolve('/export/note/[...path]', { path: encodeNotePath(note.path) }),
			reload: true
		},
		{ id: 'print', label: m.notes_print(), icon: Printer, onclick: () => window.print() },
		note.canChange && {
			id: 'rename',
			label: m.notes_rename(),
			icon: FolderInput,
			onclick: openRename
		},
		note.canChange && {
			id: 'delete',
			label: m.notes_delete(),
			icon: Trash2,
			onclick: openDelete,
			tone: 'text-danger'
		}
	]);
	const actions = $derived(offered.filter((a): a is NoteAction => Boolean(a)));

	/** Tooltips shown by a long press: touch screens have no hover. */
	let tips = $state<Record<string, boolean>>({});

	const holdForName = (id: string) =>
		holdForTooltip(() => {
			tips[id] = true;
		});

	// The size of the note's text while reading; the cookie set the first HTML, so nothing jumps.
	// It follows the size the server read only when that value changes: a refresh of the
	// layout's data alone keeps this page's old value, which would undo a size chosen in place.
	const loadedSize = $derived(data.noteSize);
	let size = $derived(loadedSize);

	function openRename() {
		newName = noteName(note.path);
		newFolder = folderOf(note.path);
		renameForm.error = null;
		renaming = true;
	}

	function openDelete() {
		deleteForm.error = null;
		deleting = true;
	}

	onMount(() => {
		// One-off signals from the redirect that brought us here; the address drops them.
		const params = page.url.searchParams;
		const links = params.get('links');
		if (links !== null) movedLinks = Number(links) || 0;
		if (params.has('edit') && note.canChange) startEditing();
		if (links !== null || params.has('edit')) {
			void replaceState(
				resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(note.path) }),
				page.state
			);
		}
	});

	const { form, enhance, submitting, message, reset } = superForm<
		Infer<typeof noteEditSchema>,
		NoteSaveMessage
	>(
		untrack(() => data.edit.form),
		{
			resetForm: false,
			onUpdated({ form }) {
				if (form.message?.kind === 'saved') editing = false;
			}
		}
	);

	/** The editor, once it has loaded; until then the note stays as it is read. */
	let editor = $state.raw<EditorView>();
	const ready = $derived(editing && editor !== undefined);
	const opening = $derived(editing && !ready);
	/** The editor did not load, so the note went back to being read. */
	let editorFailed = $state(false);
	/** The title is the text's first heading, so while editing it is there and not over it too. */
	let titleInText = $state(false);
	let propertiesOpen = $state(false);
	/** The browser leaves the scroll alone while the editor and the note take each other's place. */
	let steady = $state(false);
	$effect(() => {
		if (editing) {
			steady = true;
			return;
		}
		const done = setTimeout(() => (steady = false), 500);
		return () => clearTimeout(done);
	});
	const titleMoved = $derived(ready && titleInText);
	const hasProperties = $derived(hasFrontMatter($form.content));

	/** The cursor in the front matter, which the editor keeps out of sight until then. */
	function openProperties() {
		editor?.dispatch({ selection: { anchor: 4 }, scrollIntoView: true });
		editor?.focus();
	}

	/** Whether the title over the note is its text's first heading, which the reader then drops. */
	function titleComesFrom(markdown: string): boolean {
		const shown = reader?.querySelector('[data-testid="note-content"]');
		return note.render && placed > 0 && shown && !shown.querySelector('.note-render-fallback')
			? leftOutTitle(markdown, shown)
			: startsWithTitle(markdown, note.title);
	}

	function startEditing() {
		reset({ data: data.edit.form.data });
		titleInText = titleComesFrom(data.edit.form.data.content);
		editorFailed = false;
		editing = true;
	}

	function stopEditing() {
		reset({ data: data.edit.form.data });
		editing = false;
	}

	function editorDidNotLoad() {
		stopEditing();
		editorFailed = true;
	}

	async function reloadNote() {
		await invalidateAll();
		reset({ data: data.edit.form.data });
		// The reader has not drawn the new text yet, so its first line says it.
		titleInText = startsWithTitle($form.content, note.title);
		editor?.focus();
	}

	/**
	 * What the notebook view's checks found: the note at this path now, or null when there is
	 * none. An edit in progress is never touched: another note at the path counts as gone, and a
	 * newer version shows the conflict at once; saving still gets the conflict. Otherwise the note
	 * renders again with the new content.
	 */
	function seen(at: NoteAt | null) {
		if (editing) {
			gone = at === null || at.id !== $form.noteId;
			if (!gone && at && at.version !== $form.version && $message?.kind !== 'conflict') {
				$message = { kind: 'conflict' };
			}
			return;
		}
		gone = at === null;
		if (at && noteChanged(at, note)) void invalidate(NOTE_DEPENDENCY);
	}

	const watch = useNoteWatch();
	$effect(() => watch?.watch({ path: params.path, seen }));

	/** The result of the "fix the links" form, from `page.form`. */
	const fixResult = $derived(
		page.form as { linksFixed?: boolean; fixLinksError?: NoteActionError } | null
	);

	/** A message's text runs, each marked when it sits inside its `{#link}` markup. */
	function linkRuns(parts: MessagePart[]): { text: string; link: boolean }[] {
		const runs: { text: string; link: boolean }[] = [];
		let inLink = false;
		for (const part of parts) {
			if (part.type === 'markup-start' && part.name === 'link') inLink = true;
			else if (part.type === 'markup-end' && part.name === 'link') inLink = false;
			else if (part.type === 'text') runs.push({ text: part.value, link: inLink });
		}
		return runs;
	}

	/** The notice for a single moved link: its text runs and the note's place now. */
	const movedOne = $derived.by(() => {
		if (note.movedLinks.length !== 1) return null;
		const [moved] = note.movedLinks;
		const parts = m.notes_link_moved.parts({
			old: moved.target,
			new: readablePath(moved.path).replace(/\.md$/i, '')
		});
		return {
			runs: linkRuns(parts),
			href: resolve('/(notebook)/notes/[...path]', { path: encodeNotePath(moved.path) })
		};
	});
</script>

{#snippet fixLinks()}
	<form method="POST" action="?/fixLinks" use:kitEnhance>
		<Button type="submit" data-variant="secondary" data-testid="fix-moved-links">
			{note.movedLinks.length === 1 ? m.notes_fix_link() : m.notes_fix_links()}
		</Button>
	</form>
{/snippet}

<!-- What stands between the title and the text. While the title is edited in the text, the editor
     has it there. -->
{#snippet about()}
	<div class="flex flex-col gap-5" class:pt-4={titleMoved}>
		<div class="flex flex-col items-start gap-4">
			{#if note.description}
				<!-- From 1024 px as wide as the note's text, so both end at the same edge. -->
				<p
					data-testid="note-description"
					class="max-w-[68ch] font-note text-lg wrap-anywhere text-ink-muted lg:max-w-none"
				>
					{note.description}
				</p>
			{/if}
			<div class="relative w-full print:hidden">
				<!-- Out of reach while editing, with its place kept so that the text stays where it was. -->
				<div
					class={['flex flex-wrap items-center gap-3', ready && 'invisible']}
					data-testid="note-toolbar"
				>
					{#if note.shared}
						<Badge tone="sun">{m.notes_shared_note()}</Badge>
					{:else if protectedByFolder}
						<Badge tone="outline" title={m.notes_protect_hint()}>
							<ShieldCheck aria-hidden="true" class="size-4" />
							{m.notes_protected_by_folder()}
						</Badge>
					{/if}
					<!-- Icon buttons in one row at every width, each named by its tooltip. Eight 44 px
					     targets fit a 390 px phone only edge to edge, so the gap starts at 640 px. -->
					<div
						role="group"
						aria-label={m.notes_actions()}
						class="flex items-center sm:gap-1"
						data-testid="note-actions"
					>
						{#each actions as action (action.id)}
							<Tooltip type={action.hint ? 'description' : 'label'} bind:open={tips[action.id]}>
								<TooltipTrigger
									aria-label={action.label}
									data-variant={action.variant ?? 'ghost'}
									data-size="icon"
									data-toggle={action.filled ? 'icon' : undefined}
									data-testid="note-{action.id}"
									onclick={action.onclick}
								>
									{#snippet render({ props })}
										{#if action.href}
											<!-- eslint-disable svelte/no-navigation-without-resolve -- built with resolve() above -->
											<a
												{...props}
												href={action.href}
												type={undefined}
												data-sveltekit-reload={action.reload || undefined}
												{@attach holdForName(action.id)}
											>
												<action.icon aria-hidden="true" class={action.tone ?? 'text-navy'} />
											</a>
											<!-- eslint-enable svelte/no-navigation-without-resolve -->
										{:else}
											<button
												{...props}
												type={action.form ? 'submit' : 'button'}
												form={action.form}
												aria-pressed={action.pressed}
												aria-busy={(action.id === 'edit' && opening) || undefined}
												{@attach holdForName(action.id)}
											>
												{#if action.id === 'edit' && opening}
													<Spinner size="sm" />
												{:else}
													<action.icon
														aria-hidden="true"
														class={action.variant === 'primary' ? '' : (action.tone ?? 'text-navy')}
														fill={action.filled && action.pressed ? 'currentColor' : 'none'}
													/>
												{/if}
											</button>
										{/if}
									{/snippet}
								</TooltipTrigger>
								<TooltipContent side="bottom">
									{#if action.hint}
										<span class="block font-semibold">{action.label}</span>
										<span class="block font-normal">{action.hint}</span>
									{:else}
										{action.label}
									{/if}
								</TooltipContent>
							</Tooltip>
						{/each}
					</div>
					<NoteSizeButtons bind:size />
				</div>
				{#if ready && hasProperties}
					<Button
						data-variant="ghost"
						class="absolute top-0 -left-4.5"
						onclick={openProperties}
						data-testid="edit-properties"
					>
						{m.notes_properties_edit()}
					</Button>
				{/if}
			</div>
		</div>
		<p class="flex flex-wrap gap-x-4 gap-y-1 text-base text-ink-muted">
			<span>{m.notes_updated({ date: formatDateTime(note.updatedAt) })}</span>
			<span aria-hidden="true">·</span>
			<span>{m.notes_version({ version: note.version })}</span>
		</p>

		{#if note.tags.length > 0}
			<div class="flex flex-col gap-2">
				<h2 class="sr-only">{m.notes_tags()}</h2>
				<ul class="flex flex-wrap gap-2">
					{#each note.tags as tag (tag)}
						<li><Badge tone="sun">#{tag}</Badge></li>
					{/each}
				</ul>
			</div>
		{/if}

		{#if note.properties.length > 0}
			<!-- From 1024 px as wide as the note's text, so both end at the same edge. -->
			<details
				bind:open={propertiesOpen}
				class="max-w-[68ch] rounded-control border border-line bg-surface px-5 py-3 lg:max-w-none"
				data-testid="note-properties"
			>
				<summary class="cursor-pointer text-base font-semibold">{m.notes_properties()}</summary>
				<dl class="mt-3 grid grid-cols-[auto_1fr] gap-x-6 gap-y-1.5 text-base">
					{#each note.properties as property (property.key)}
						<dt class="font-semibold text-ink-soft">{property.key}</dt>
						<dd class="break-words">{property.value}</dd>
					{/each}
				</dl>
			</details>
		{/if}
	</div>
{/snippet}

<!-- In one of the two places at a time: the header has it until the editor is ready. -->
{#snippet aboutInText()}
	{#if ready}{@render about()}{/if}
{/snippet}

<svelte:head>
	<title>{note.title} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<article
	class={['flex flex-col', titleMoved ? 'gap-5' : 'gap-8', steady && '[overflow-anchor:none]']}
	data-note-size={size}
>
	<!-- A note outside any folder leaves nothing to see here once its title is in the text. -->
	<header class={['flex flex-col gap-5', titleMoved && folders.length === 0 && '-mb-5']}>
		{#if folders.length > 0}
			<nav aria-label={m.notes_breadcrumb()}>
				<ol class="flex flex-wrap items-center gap-1 text-base text-ink-muted">
					{#each folders as folder, i (i)}
						<li class="flex items-center gap-1">
							{#if i > 0}<ChevronRight aria-hidden="true" class="size-4 shrink-0" />{/if}
							<a
								href={resolve('/(notebook)/folder/[...path]', { path: encodeNotePath(folder) })}
								class="inline-flex min-h-11 items-center gap-1.5 rounded-control px-1.5 wrap-anywhere hover:bg-wash hover:text-ink"
							>
								{#if mountKind && folder === mountRoot}
									<SharedFolderIcon kind={mountKind} class="size-4 shrink-0 text-navy" />
								{/if}
								{folderName(folder)}
							</a>
						</li>
					{/each}
				</ol>
			</nav>
		{/if}

		{#if titleMoved}
			<h1 data-testid="note-title" class="sr-only">{note.title}</h1>
		{:else}
			<div class="flex flex-col gap-4">
				<h1
					data-testid="note-title"
					class="max-w-full font-note-title text-4xl wrap-anywhere sm:text-5xl"
				>
					{note.title}
				</h1>
				{@render about()}
			</div>
		{/if}
	</header>

	{#if note.builtInCopy && !editing}
		<BuiltInCopy
			name={note.builtInCopy.name}
			newerDefault={note.builtInCopy.newerDefault}
			canChange={note.canChange}
		/>
	{/if}

	{#if gone || $message?.kind === 'gone'}
		<Alert class="max-w-[68ch] print:hidden" data-testid="note-gone">
			{m.notes_gone()}
			{#snippet actions()}
				<Button data-variant="secondary">
					{#snippet render({ props })}
						<a {...props} type={undefined} href={resolve('/(notebook)/notes')}>
							{m.notes_gone_link()}
						</a>
					{/snippet}
				</Button>
			{/snippet}
		</Alert>
	{/if}

	{#if editing}
		<!-- Until it has loaded, out of sight and of reach. -->
		<div
			class={ready ? 'flex flex-col gap-5' : 'absolute h-0 w-full overflow-hidden'}
			inert={!ready}
		>
			<h2 class="sr-only">{m.notes_editing_title()}</h2>

			{#if $message?.kind === 'conflict'}
				<Alert kind="error" title={m.notes_conflict_title()}>
					{m.notes_conflict_body()}
					{#snippet actions()}
						<Button
							data-variant="secondary"
							onclick={reloadNote}
							pendingAnnouncement={m.common_loading()}
						>
							{m.common_reload()}
						</Button>
					{/snippet}
				</Alert>
			{:else if $message?.kind === 'too_large'}
				<Alert kind="error">{m.notes_too_large({ kb: MAX_NOTE_KB })}</Alert>
			{:else if $message?.kind === 'storage_full'}
				<Alert kind="error" data-testid="storage-full-alert">
					{$message.shared ? m.storage_full_shared() : m.storage_full()}
				</Alert>
			{:else if $message?.kind === 'busy'}
				<Alert kind="error">{m.notes_action_busy()}</Alert>
			{:else if $message?.kind === 'error'}
				<Alert kind="error">{m.notes_save_error()}</Alert>
			{/if}

			<!-- The editor takes what goes under the title when it opens. -->
			{#key titleInText}
				<NoteEditor
					label={m.notes_editor_label()}
					context={note.render?.context}
					underTitle={titleInText ? aboutInText : undefined}
					propertiesOutside
					bind:view={editor}
					onfail={editorDidNotLoad}
					bind:value={$form.content}
				/>
			{/key}

			<!-- The editor stays out of the form: the page's own forms and buttons are in it, under the
			     title. -->
			<form method="POST" action="?/save" use:enhance class="flex flex-wrap gap-4">
				<input type="hidden" name="version" value={$form.version} />
				<input type="hidden" name="noteId" value={$form.noteId} />
				<input type="hidden" name="content" value={$form.content} />
				<Button data-variant="primary" type="submit" disabled={$submitting}>
					{#if $submitting}<Spinner
							size="sm"
							decorative
						/>{m.common_saving()}{:else}{m.common_save()}{/if}
				</Button>
				<Button data-variant="secondary" onclick={stopEditing}>{m.common_cancel()}</Button>
			</form>
		</div>
	{:else}
		{#if editorFailed}
			<Alert kind="error" class="max-w-[68ch]" data-testid="editor-failed">
				{m.notes_action_error()}
				{#snippet actions()}
					<Button data-variant="secondary" onclick={() => location.reload()}>
						{m.common_reload()}
					</Button>
				{/snippet}
			</Alert>
		{:else if $message?.kind === 'saved'}
			<Alert kind="success" class="max-w-[68ch]">{m.notes_saved()}</Alert>
		{:else if movedLinks !== null}
			<Alert kind="success" class="max-w-[68ch]" data-testid="note-moved">
				{movedLinks === 0 ? m.notes_moved() : m.notes_moved_links({ count: movedLinks })}
			</Alert>
		{/if}
		{#if fixResult?.linksFixed}
			<Alert kind="success" class="max-w-[68ch]" data-testid="links-fixed">
				{m.notes_links_fixed()}
			</Alert>
		{:else if fixResult?.fixLinksError}
			<Alert kind="error" class="max-w-[68ch]">
				{noteActionMessage(fixResult.fixLinksError, 'note')}
			</Alert>
		{/if}
		{#if note.movedLinks.length > 0}
			<!-- Links to notes that moved; the button only for people who may change this note. -->
			<Alert
				class="max-w-[68ch] print:hidden"
				data-testid="moved-links"
				actions={note.canChange ? fixLinks : undefined}
			>
				{#if movedOne}
					<!-- On one line: any space between the tags would show around the link. -->
					<!-- prettier-ignore -->
					{#each movedOne.runs as run, i (i)}{#if run.link}<a href={movedOne.href} class="font-semibold text-navy underline">{run.text}</a>{:else}{run.text}{/if}{/each}
				{:else}
					{m.notes_links_moved({ count: note.movedLinks.length })}
				{/if}
			</Alert>
		{/if}
	{/if}
	<!-- Mounted while editing too, so Save and Cancel find the note's HTML in place: a saved text
	     renders again behind it, as on a refresh. -->
	<div hidden={ready} bind:this={reader}>
		<NoteBody
			content={note.content}
			render={note.render}
			quiet={editing}
			onplaced={() => placed++}
			data-testid="note-content"
		/>
	</div>
	<NoteOutline {reader} {placed} editor={ready ? { view: editor, text: $form.content } : null} />
</article>

<!-- Sent by buttons of the note's actions, which the page draws in one of two places. -->
<form id="note-favourite-form" method="POST" action="?/favourite" use:kitEnhance hidden>
	<input type="hidden" name="value" value={note.favourite ? 'false' : 'true'} />
</form>
{#if !note.shared && !protectedByFolder}
	<form id="note-protect-form" method="POST" action="?/protect" use:kitEnhance hidden>
		<input type="hidden" name="value" value={note.isProtected ? 'false' : 'true'} />
	</form>
{/if}

{#if note.canChange}
	<Dialog bind:open={renaming}>
		<DialogBackdrop />
		<DialogContent initialFocus="[data-autofocus]" data-testid="rename-note-dialog">
			<DialogTitle>{m.notes_rename_title()}</DialogTitle>
			<form
				method="POST"
				action="?/move"
				use:kitEnhance={dialogSubmit(renameForm, () => (renaming = false))}
				class="flex flex-col gap-5"
			>
				<input type="hidden" name="noteId" value={note.id} />
				{#if renameForm.error}
					<Alert kind="error">{noteActionMessage(renameForm.error, 'note')}</Alert>
				{/if}
				<Field>
					<FieldLabel>{m.notes_item_name()}</FieldLabel>
					<FieldDescription>{m.notes_rename_hint()}</FieldDescription>
					<Input
						name="name"
						required
						maxlength={200}
						autocomplete="off"
						data-autofocus
						bind:value={newName}
					/>
				</Field>
				<Field>
					<FieldLabel>{m.notes_item_folder()}</FieldLabel>
					<Select name="folder" items={moveChoices} bind:value={newFolder}>
						<SelectTrigger>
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
		<AlertDialogContent data-testid="delete-note-dialog">
			<AlertDialogTitle>{m.notes_delete_title()}</AlertDialogTitle>
			<AlertDialogDescription>
				{mountKind === 'team'
					? m.notes_delete_body_team({ name: noteName(note.path) })
					: mountKind === 'share'
						? m.notes_delete_body_share({ name: noteName(note.path) })
						: m.notes_delete_body({ name: noteName(note.path) })}
			</AlertDialogDescription>
			<form
				method="POST"
				action="?/delete"
				use:kitEnhance={dialogSubmit(deleteForm, () => (deleting = false))}
				class="flex flex-col gap-5"
			>
				<input type="hidden" name="noteId" value={note.id} />
				{#if deleteForm.error}
					<Alert kind="error">{noteActionMessage(deleteForm.error, 'note')}</Alert>
				{/if}
				<div class="flex flex-wrap gap-3">
					<Button type="submit" data-variant="danger" disabled={deleteForm.pending}>
						{#if deleteForm.pending}<Spinner size="sm" decorative />{/if}
						<Trash2 aria-hidden="true" class="size-5" />
						{m.notes_delete_confirm()}
					</Button>
					<AlertDialogClose data-variant="secondary">{m.common_cancel()}</AlertDialogClose>
				</div>
			</form>
		</AlertDialogContent>
	</AlertDialog>
{/if}
