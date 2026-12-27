<script lang="ts">
	import { flushSync, onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import { afterNavigate, beforeNavigate, invalidate } from '$app/navigation';
	import { page } from '$app/state';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import ChevronUp from '@lucide/svelte/icons/chevron-up';
	import House from '@lucide/svelte/icons/house';
	import PanelLeftClose from '@lucide/svelte/icons/panel-left-close';
	import PanelLeftOpen from '@lucide/svelte/icons/panel-left-open';
	import Search from '@lucide/svelte/icons/search';
	import Trash2 from '@lucide/svelte/icons/trash-2';
	import Users from '@lucide/svelte/icons/users';
	import { Button } from '@ui-sdk/svelte/button';
	import { Input, InputGroup } from '@ui-sdk/svelte/input';
	import { useShortcut } from '@ui-sdk/svelte/shortcuts';
	import { Tooltip, TooltipContent, TooltipShortcut, TooltipTrigger } from '@ui-sdk/svelte/tooltip';
	import { resolve } from '$app/paths';
	import { m } from '#lib/paraglide/messages.js';
	import FilePlus from '@lucide/svelte/icons/file-plus';
	import FolderPlus from '@lucide/svelte/icons/folder-plus';
	import { buildTree, folderOf } from '#lib/notes/tree.ts';
	import { provideNoteWatch } from '#lib/notes/note-watch.ts';
	import {
		NOTEBOOK_DEPENDENCY,
		OPEN_DIALOG,
		startRefresh,
		trackPosts,
		type NotebookStamp,
		type PostTracker
	} from '#lib/notes/refresh.ts';
	import {
		SIDEBAR_SHORTCUT,
		SIDEBAR_STORAGE_KEY,
		SIDEBAR_WIDTH,
		SIDEBAR_WIDTH_STORAGE_KEY,
		sidebarCookie,
		sidebarState,
		sidebarWidth,
		sidebarWidthCookie,
		sidebarWidthRem,
		type SidebarState
	} from '#lib/notes/sidebar.ts';
	import CreateDialog from '#lib/components/notes/CreateDialog.svelte';
	import { preloadRendererWhenIdle } from '#lib/markdown/browser/preload.ts';
	import NoteTree from '#lib/components/notes/NoteTree.svelte';
	import SidebarHandle from '#lib/components/notes/SidebarHandle.svelte';
	import SortMenu from '#lib/components/notes/SortMenu.svelte';
	import { rendersNote } from '#lib/notes/loading.ts';
	import type { LayoutProps } from './$types';

	let { data, children }: LayoutProps = $props();

	const tree = $derived(buildTree(data.folders, data.notes, data.builtInSkills, data));
	let orderFailed = $state(false);
	// The note on screen, the built-in skill on screen or the folder on screen: the tree opens
	// its folders and marks it. The address can have another path than the tree: `@Name/…` opens a
	// shared folder at every place. So the path is the one the page loaded, or the one where the
	// last check found that note: the page does not load again while the person edits.
	const loaded = $derived((page.data as { note?: { id: string; path: string } }).note);
	let found = $state.raw<{ of: typeof loaded; path: string } | null>(null);
	const onNote = $derived(page.route.id === '/(notebook)/notes/[...path]');
	const note = $derived(
		onNote
			? ((found?.of === loaded ? found?.path : undefined) ?? loaded?.path ?? page.params.path)
			: undefined
	);
	const skill = $derived(
		page.route.id?.startsWith('/(notebook)/skills/') ? page.params.name : undefined
	);
	const folder = $derived(
		page.route.id === '/(notebook)/folder/[...path]'
			? page.params.path?.replace(/\/+$/, '')
			: undefined
	);
	let listOpen = $state(false);
	let newNote = $state(false);
	let newFolder = $state(false);
	// New notes and folders go into the folder on screen, or next to the note on screen.
	const here = $derived(folder ?? (note ? folderOf(note) : ''));

	afterNavigate(() => {
		listOpen = false;
		orderFailed = false;
	});

	// On a phone the list closes when a note is the target, so the page is not left behind it.
	beforeNavigate(({ to }) => {
		if (rendersNote(to?.route.id)) listOpen = false;
	});

	// Once the notebook has loaded, the browser loads the note renderer's core when it is idle.
	onMount(() => preloadRendererWhenIdle());

	// What assistants and other people change shows without a reload: see `refresh.ts`.
	const noteWatch = provideNoteWatch();
	let posts: PostTracker | undefined;

	async function checkNotebook() {
		const open = noteWatch.current;
		const query = open ? `?${new URLSearchParams({ note: open.path })}` : '';
		const response = await fetch(`${resolve('/notes-stamp')}${query}`, { cache: 'no-store' });
		if (!response.ok) return;
		const now = (await response.json()) as NotebookStamp;
		// Started in the same tick, both reloads go to the server as one request.
		const reload = now.stamp === data.stamp ? null : invalidate(NOTEBOOK_DEPENDENCY);
		if (open && now.note && noteWatch.current === open) {
			const { at } = now.note;
			if (at && at.id === loaded?.id) found = { of: loaded, path: at.path };
			open.seen(at);
		}
		await reload;
	}

	onMount(() => {
		posts = trackPosts({ document, now: Date.now });
		const stop = startRefresh(
			{
				document,
				window,
				setInterval: (run, ms) => window.setInterval(run, ms),
				clearInterval: (id) => window.clearInterval(id as number),
				now: Date.now
			},
			{
				check: checkNotebook,
				paused: () => Boolean(posts?.pending()) || document.querySelector(OPEN_DIALOG) !== null
			}
		);
		return () => {
			stop();
			posts?.stop();
		};
	});

	// Every form post the page handles ends in a change of the page.
	$effect(() => {
		void [page.data, page.form, page.status, page.url];
		untrack(() => posts?.settled());
	});

	// From 1024 px the sidebar collapses; the cookie set the first HTML, so nothing jumps.
	let sidebar = $derived<SidebarState>(data.sidebar ?? 'open');
	const collapsed = $derived(sidebar === 'collapsed');
	const wide = new MediaQuery('min-width: 64rem');
	const still = new MediaQuery('prefers-reduced-motion: reduce');
	let toggle = $state<HTMLButtonElement>();
	const toggleLabel = $derived(collapsed ? m.notes_sidebar_show() : m.notes_sidebar_hide());

	// The width the server read sets the first one. Once the person changes it on this page, a
	// refresh of the data, which may carry an older cookie, never replaces it.
	let chosenWidth = $state<number | null>(null);
	const width = $derived(chosenWidth ?? data.sidebarWidth ?? SIDEBAR_WIDTH.default);

	function store(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			// Storage blocked: the cookie still keeps the choice.
		}
	}

	function keep(state: SidebarState) {
		store(SIDEBAR_STORAGE_KEY, state);
		document.cookie = sidebarCookie(state, location.protocol === 'https:');
	}

	function keepWidth(width: number) {
		store(SIDEBAR_WIDTH_STORAGE_KEY, String(width));
		document.cookie = sidebarWidthCookie(width, location.protocol === 'https:');
	}

	function setSidebar(state: SidebarState) {
		sidebar = state;
		keep(state);
	}

	// The sidebar moves only after the person toggles it here: never on load, and never when the
	// stored choice comes back (layout.css).
	let moves = $state(false);
	let panel = $state<HTMLDivElement>();
	let column = $state<HTMLDivElement>();
	let follow: Animation | undefined;

	/**
	 * The columns take their new widths at once, so the note lays out once. The panel's CSS
	 * transition moves it; the note column starts where it was and slides to its place in the
	 * same time and curve, with a transform only. With reduced motion nothing slides.
	 */
	function toggleSidebar() {
		moves = true;
		const from = column?.getBoundingClientRect().left;
		flushSync(() => setSidebar(collapsed ? 'open' : 'collapsed'));
		follow?.cancel();
		if (still.current || !panel || !column || from === undefined) return;
		const { transitionDuration, transitionTimingFunction } = getComputedStyle(panel);
		const duration = parseFloat(transitionDuration) * 1000;
		const shift = from - column.getBoundingClientRect().left;
		if (!duration || !shift) return;
		follow = column.animate([{ transform: `translateX(${shift}px)` }, { transform: 'none' }], {
			duration,
			easing: transitionTimingFunction
		});
	}

	onMount(() => {
		// The cookies are what the server drew. Without one (cleared, or expired), the stored choice
		// comes back; with one, the storage follows it.
		let stored: SidebarState | null;
		let storedWidth: number | null;
		try {
			stored = sidebarState(localStorage.getItem(SIDEBAR_STORAGE_KEY));
			storedWidth = sidebarWidth(localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY));
		} catch {
			return;
		}
		if (data.sidebar === null && stored) setSidebar(stored);
		else if (data.sidebar !== null && stored !== data.sidebar) keep(data.sidebar);
		if (data.sidebarWidth === null && storedWidth) {
			chosenWidth = storedWidth;
			keepWidth(storedWidth);
		} else if (data.sidebarWidth !== null && storedWidth !== data.sidebarWidth) {
			keepWidth(data.sidebarWidth);
		}
	});

	function onToggle(event: SubmitEvent) {
		// With scripts the page changes in place; the form posts only before or without them.
		event.preventDefault();
		toggleSidebar();
	}

	/** The shortcut is for the wide layout, and never while typing in a field or the editor. */
	function shortcutApplies(): boolean {
		if (!wide.current) return false;
		const focused = document.activeElement;
		return !(
			focused instanceof HTMLElement &&
			(focused.isContentEditable || focused.matches('input, textarea, select'))
		);
	}

	useShortcut(
		SIDEBAR_SHORTCUT,
		() => {
			toggleSidebar();
			// The focus may have been inside the sidebar that just went away: the toggle keeps it.
			toggle?.focus();
		},
		{ when: shortcutApplies, description: m.notes_sidebar_hide() }
	);

	// Home sits above the tree, and Shared with me and the recycle bin at its end, drawn like its
	// folders: 44 px rows below 1024 px, where the list is for touch, 36 px in the sidebar.
	const place =
		'flex min-h-11 items-center gap-2 rounded-control py-1.5 pr-2 pl-2 font-semibold hover:bg-wash lg:min-h-9';
	const inHome = $derived(page.route.id === '/(notebook)/notes');
	const inShared = $derived(page.route.id === '/(notebook)/shared');
	const inTrash = $derived(page.route.id === '/(notebook)/trash');
</script>

<!-- One row per layout: at the top of the panel on a phone, at the top of the card from 1024 px.
     The row that is not shown is out of reach of the keyboard and screen readers too. -->
{#snippet search(where: 'phone' | 'wide')}
	<div class={['gap-3', where === 'phone' ? 'flex lg:hidden' : 'hidden p-1.5 lg:flex']}>
		<form
			method="GET"
			action={resolve('/(notebook)/search')}
			role="search"
			class="min-w-0 flex-1"
			data-testid="notes-search-{where}"
		>
			<InputGroup>
				<Search aria-hidden="true" />
				<Input
					type="search"
					name="q"
					enterkeyhint="search"
					aria-label={m.search_label()}
					placeholder={m.search_title()}
					data-testid="notes-search-input"
				/>
			</InputGroup>
		</form>
		<SortMenu order={data.order} folderPosition={data.folderPosition} bind:failed={orderFailed} />
	</div>
{/snippet}

<div
	class={[
		// 18 px under the header's logo line.
		'mx-auto grid w-full max-w-7xl flex-1 gap-8 px-4 pt-4.5 pb-8 max-lg:content-start sm:px-8 lg:gap-12 lg:pb-12',
		// While the sidebar moves, the note column and the panel overhang the page's sides.
		'lg:overflow-x-clip',
		// Collapsed, the first column is the width of its button (40 px from 640 px), and the note
		// takes the rest.
		collapsed
			? 'lg:grid-cols-[2.5rem_minmax(0,1fr)]'
			: 'lg:grid-cols-[var(--sidebar-width)_minmax(0,1fr)]'
	]}
	style:--sidebar-width={sidebarWidthRem(width)}
	data-sidebar={sidebar}
	data-sidebar-motion={moves ? '' : undefined}
	data-testid="notebook"
>
	<aside
		class="flex min-w-0 flex-col gap-4 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-4rem)] lg:self-start print:hidden"
		data-testid="notes-aside"
	>
		<!-- On a phone only this button sits above the note; search, New note, New folder and the list open from it.
		     It is larger than other buttons and sky, so a new user sees it as the way in. -->
		<Button
			data-variant="primary"
			class="min-h-13 w-full text-base lg:hidden"
			aria-expanded={listOpen}
			aria-controls="notes-panel"
			data-testid="notes-list-toggle"
			onclick={() => (listOpen = !listOpen)}
		>
			{listOpen ? m.notes_hide_list() : m.notes_show_list()}
			{#if listOpen}
				<ChevronUp aria-hidden="true" class="size-5" />
			{:else}
				<ChevronDown aria-hidden="true" class="size-5" />
			{/if}
		</Button>
		<!-- From 1024 px: collapses and reopens the sidebar, in the same place either way. With
		     scripts it changes only this page, so it never holds the checks (refresh.ts). -->
		<form
			method="POST"
			action={resolve('/notes-sidebar')}
			class="hidden lg:flex"
			onsubmit={onToggle}
			data-in-place
		>
			<input type="hidden" name="collapsed" value={collapsed ? '0' : '1'} />
			<input type="hidden" name="back" value={`${page.url.pathname}${page.url.search}`} />
			<Tooltip type="label" shortcut={SIDEBAR_SHORTCUT}>
				<TooltipTrigger
					aria-label={toggleLabel}
					data-variant="ghost"
					data-size="icon"
					data-testid="sidebar-toggle"
				>
					{#snippet render({ props })}
						<button
							{...props}
							bind:this={toggle}
							type="submit"
							aria-expanded={!collapsed}
							aria-controls="notes-panel"
						>
							{#if collapsed}
								<PanelLeftOpen aria-hidden="true" class="text-navy" />
							{:else}
								<PanelLeftClose aria-hidden="true" class="text-navy" />
							{/if}
						</button>
					{/snippet}
				</TooltipTrigger>
				<TooltipContent side="right">
					{toggleLabel}
					<TooltipShortcut aria-hidden="true" class="ml-1.5 text-on-navy-soft" />
				</TooltipContent>
			</Tooltip>
		</form>
		<!-- From 1024 px the panel keeps its width and slides out of its narrowed column (layout.css),
		     with the handle that changes it. Out of reach from the first moment of a collapse, and
		     out of the layout at its end. -->
		<div
			bind:this={panel}
			id="notes-panel"
			class={[
				'relative min-h-0 flex-col gap-4 lg:w-(--sidebar-width)',
				listOpen ? 'flex' : 'hidden',
				collapsed ? 'lg:hidden' : 'lg:flex'
			]}
			inert={collapsed && wide.current}
			data-sidebar-panel
		>
			<SidebarHandle
				bind:width={() => width, (next: number) => (chosenWidth = next)}
				controls="notes-panel"
				onsettle={keepWidth}
			/>
			{@render search('phone')}
			<div class="flex gap-3">
				<Button
					data-variant="primary"
					class="min-w-0 flex-1 px-3 whitespace-nowrap"
					onclick={() => (newNote = true)}
					data-testid="new-note"
				>
					<FilePlus aria-hidden="true" class="size-4.5" />
					{m.notes_new_note()}
				</Button>
				<Button
					data-variant="secondary"
					class="min-w-0 flex-1 px-3 whitespace-nowrap"
					onclick={() => (newFolder = true)}
					data-testid="new-folder"
				>
					<FolderPlus aria-hidden="true" class="size-4.5" />
					{m.notes_new_folder()}
				</Button>
			</div>
			<div
				class="flex min-h-0 flex-col rounded-card border border-line bg-surface p-1.5 text-note"
				data-testid="notes-card"
			>
				{@render search('wide')}
				<!-- Outside the scroll box, so it shows wherever the list is. -->
				{#if orderFailed}
					<p class="px-3.5 py-1.5 text-danger" role="alert">{m.notes_action_error()}</p>
				{/if}
				<!-- The padding sits inside the scroll box, so focus rings at its edges are not cut. -->
				<nav
					id="notes-sidebar"
					aria-label={m.notes_sidebar_label()}
					class="flex min-h-0 flex-col gap-0.5 overflow-y-auto p-1.5"
				>
					<ul class="flex flex-col gap-0.5" data-testid="notes-home-place">
						<li>
							<a
								href={resolve('/(notebook)/notes')}
								aria-current={inHome ? 'page' : undefined}
								class={[place, inHome && 'bg-selection']}
								data-testid="notes-home"
							>
								<span aria-hidden="true" class="size-3.5 shrink-0"></span>
								<House aria-hidden="true" class="size-4 shrink-0 text-navy" />
								<span class="truncate">{m.notes_home()}</span>
							</a>
						</li>
					</ul>
					{#if data.notes.length === 0 && data.folders.length === 0}
						<p class="px-2 py-1.5 text-ink-muted">{m.notes_sidebar_empty()}</p>
					{/if}
					<!-- Never empty: the Skills folder is always there, with the built-in skills. -->
					<NoteTree root={tree} current={note} {skill} {folder} />

					<ul class="flex flex-col gap-0.5" data-testid="notes-places">
						<li>
							<a
								href={resolve('/(notebook)/shared')}
								aria-current={inShared ? 'page' : undefined}
								class={[place, inShared && 'bg-selection']}
							>
								<span aria-hidden="true" class="size-3.5 shrink-0"></span>
								<Users aria-hidden="true" class="size-4 shrink-0 text-navy" />
								<span class="truncate">{m.shared_open_link()}</span>
							</a>
						</li>
						<li>
							<a
								href={resolve('/(notebook)/trash')}
								aria-current={inTrash ? 'page' : undefined}
								class={[place, inTrash && 'bg-selection']}
							>
								<span aria-hidden="true" class="size-3.5 shrink-0"></span>
								<Trash2 aria-hidden="true" class="size-4 shrink-0 text-navy" />
								<span class="truncate">{m.trash_open()}</span>
							</a>
						</li>
					</ul>
				</nav>
			</div>
		</div>
	</aside>

	<!-- Moving inside the view, only this column rises into place (layout.css); the sidebar stays. -->
	<div bind:this={column} class="min-w-0" data-page-transition-inner>
		<!-- A fresh page per note and per folder, so edit state and form messages never leak. By the
		     address: a new place of the shared folder gives `note` another path, and the text that
		     the person edits must stay. -->
		{#key (onNote ? page.params.path : undefined) ?? skill ?? folder}
			{@render children()}
		{/key}
	</div>
</div>

<CreateDialog kind="note" bind:open={newNote} folders={data.targets} folder={here} />
<CreateDialog kind="folder" bind:open={newFolder} folders={data.targets} folder={here} />
