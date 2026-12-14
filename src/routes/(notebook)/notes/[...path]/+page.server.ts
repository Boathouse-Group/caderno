import { error, fail, redirect } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { builtInSkillHref, noteHref } from '#lib/notes/href.ts';
import { builtInCopyOf } from '#lib/server/skills/skills.ts';
import { NOTE_DEPENDENCY } from '#lib/notes/refresh.ts';
import { NOTE_SIZE_COOKIE, noteSize } from '#lib/notes/note-size.ts';
import { pageTitle } from '#lib/markdown/page-meta.ts';
import {
	analyzeInWorker,
	cutAnalysis,
	keptNoteMeta,
	metaOf
} from '#lib/server/render/note-parse.ts';
import { parseStored, REPARSE_MAX_ATTEMPTS } from '#lib/server/notes/reparse.ts';
import { logParseGaveUp, logPlainNote, TIMED_OUT_BEFORE } from '#lib/server/render/note-render.ts';
import { ranOutOfTimeRecently, rememberTimeout } from '#lib/server/render/timeouts.ts';
import { m } from '#lib/paraglide/messages.js';
import { noticeWhenSuspended } from '#lib/server/admin/suspension.ts';
import { logger } from '#lib/server/logger.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { setNoteProtected } from '#lib/server/notes/service.ts';
import { absolute, childPath, invalidName, siteFailure } from '#lib/server/notes/site.ts';
import {
	binOf,
	canChangeNote,
	deleteNote,
	mountOf,
	moveNote,
	movedLinks,
	PageReads,
	readNote,
	repairMovedLinks,
	resolveLinks,
	writeNote
} from '#lib/server/notes/workspace.ts';
import { siteMountPath } from '#lib/notes/mount-path.ts';
import { noteRenderInput } from '#lib/server/notes/note-html.ts';
import {
	deleteNoteSchema,
	favouriteSchema,
	isStaleNoteId,
	moveNoteSchema,
	noteEditSchema,
	type NoteSaveMessage
} from '#lib/schemas/notes.ts';
import { isFavouriteId, setFavourite } from '#lib/server/notes/favourites.ts';
import { noteName } from '#lib/notes/tree.ts';
import { noteProtectSchema } from '#lib/schemas/settings.ts';
import { markActivatedIfAgentNote } from '#lib/server/onboarding/milestones.ts';
import { teamNoteHistoryPath } from '#lib/server/teams/teams.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

/*
 * The notebook view's checks reload the layout without this load: it neither reads `parent()`
 * nor depends on the layout's key, so an edit in progress keeps its text. The page invalidates
 * `NOTE_DEPENDENCY` itself, only while the note is not being edited.
 */
export const load: PageServerLoad = async ({ params, locals, cookies, depends }) => {
	if (!locals.user) redirect(303, appPaths.login);
	depends(NOTE_DEPENDENCY);
	const scope = siteScope(locals.user.id);
	const reads = new PageReads();

	let note;
	try {
		note = await readNote(scope, params.path, { pageMeta: true, reads });
	} catch (err) {
		if (err instanceof NoteError && (err.code === 'not_found' || err.code === 'invalid_path')) {
			error(404, 'not_found');
		}
		throw err;
	}

	const mount = await mountOf(scope, note.path, reads);
	if (!mount) await markActivatedIfAgentNote(locals.user.id, note.path);
	// What the last parse of this text stored (decision 0146). A pending note, or one stored
	// before the page metadata, is parsed in a parse worker (decision 0138), without the targets,
	// which stores a pending note's front matter, tags and links. A note whose parse is cut
	// would not render in time either, so it shows as plain text at once, with its file name as
	// the title. So does a text that ran out of time for this person a moment ago, without a
	// worker (decision 0145). A pending note whose parse the background job gave up on is parsed
	// the same way, which ends its pending state (the pool's fallback, decision 0151); when that
	// parse is cut too, the note shows as plain text with what is stored of it (`keptNoteMeta`).
	const timedOut = await ranOutOfTimeRecently(locals.user.id, note.content);
	const gaveUp = note.metaPending && note.metaAttempts >= REPARSE_MAX_ATTEMPTS;
	if (timedOut) logPlainNote(TIMED_OUT_BEFORE, note.id);
	else if (gaveUp) logParseGaveUp(note.id);
	let meta = timedOut ? null : note.stored;
	let parsed = true;
	if (!meta && !timedOut) {
		const parse = await parseStored(note, { logId: note.id, owner: locals.user.id });
		if ('cut' in parse && parse.cut === 'RenderTimeout') {
			await rememberTimeout(locals.user.id, note.content);
		}
		if ('result' in parse) {
			meta = metaOf(parse.result, note.content);
		} else if (gaveUp && note.kept) {
			meta = keptNoteMeta(note.kept, note.content);
			parsed = false;
		}
	}
	const title = meta ? pageTitle(meta.pageMeta, note.path) : cutAnalysis(note.path).title;
	const wikilinks = meta?.links ?? [];
	// The browser renders the note from this (decision 0150); null shows it as plain text.
	const { render, resolved } =
		meta && parsed
			? await noteRenderInput(
					scope,
					{ ...note, stored: meta },
					wikilinks,
					{ missingLabel: m.notes_missing_link(), title },
					reads
				)
			: {
					render: null,
					resolved: wikilinks.length
						? await resolveLinks(scope, note.path, wikilinks, reads)
						: new Map<string, string | null>()
				};
	// The note's wikilinks, the ones a move can leave behind.
	const links = new Map(wikilinks.map((target) => [target, resolved.get(target) ?? null]));
	// Links to notes that moved, among the ones that open nothing: free when there are none.
	const moved = await movedLinks(scope, note.path, links, reads);
	const frontmatter = meta?.frontmatter ?? {};

	const form = await superValidate(
		{ content: note.content, version: note.version, noteId: note.id },
		zod4(noteEditSchema),
		{ errors: false }
	);

	return {
		note: {
			id: note.id,
			path: note.path,
			version: note.version,
			updatedAt: note.updatedAt,
			isProtected: note.isProtected,
			shared: mount !== null,
			/** The path of the shared folder or team space the note is in. */
			mountRoot: mount && siteMountPath(mount),
			favourite: await isFavouriteId(locals.user.id, note.id),
			/** The person may edit, rename, move and delete it. */
			canChange: await canChangeNote(scope, note.path, reads),
			/** For an admin looking at a team note: where its versions can be restored. */
			teamHistoryPath: mount ? await teamNoteHistoryPath(locals.user.id, note.path) : null,
			title,
			description: meta?.pageMeta.description ?? null,
			tags: meta?.tags ?? [],
			properties: meta?.pageMeta.properties ?? [],
			/** The note's markdown, which the browser renders, or shows as plain text. */
			content: note.content,
			render,
			movedLinks: moved,
			/** A copy of a built-in skill: "Back to the default", and whether the default changed since. */
			builtInCopy: mount ? null : builtInCopyOf(note.path, note.content, frontmatter)
		},
		/** The size of the note's text as this browser last left it, so the first HTML has it. */
		noteSize: noteSize(cookies.get(NOTE_SIZE_COOKIE)),
		/*
		 * Not at the top of the data: superForm rebinds a form it finds there whenever the page
		 * updates, which would replace the text of an edit in progress. The editor takes this
		 * form when editing starts and when the person reloads the note.
		 */
		edit: { form }
	};
};

export const actions: Actions = {
	protect: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(noteProtectSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await setNoteProtected(locals.user.id, params.path, form.data.value);
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof NoteError) error(404, 'not_found');
			throw err;
		}
		return { form };
	},

	favourite: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(favouriteSchema));
		if (!form.valid) return fail(400, { favourite: 'invalid' as const });
		try {
			await setFavourite(locals.user.id, params.path, form.data.value);
		} catch (err) {
			if (err instanceof NoteError) error(404, 'not_found');
			throw err;
		}
		return { favourite: 'saved' as const };
	},

	move: async ({ request, params, locals, url }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(moveNoteSchema));
		if (!form.valid) return invalidName();
		let moved;
		try {
			const name = form.data.name.replace(/\.md$/i, '');
			moved = await moveNote(
				siteScope(locals.user.id),
				params.path,
				childPath(form.data.folder, name),
				{ expectedId: form.data.noteId }
			);
		} catch (err) {
			return siteFailure(err, params.path, 'moving a note');
		}
		redirect(303, `${absolute(noteHref(moved.to), url)}?links=${moved.updatedLinks.length}`);
	},

	fixLinks: async ({ params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		let fixed;
		try {
			({ fixed } = await repairMovedLinks(siteScope(locals.user.id), params.path));
		} catch (err) {
			const failure = siteFailure(err, params.path, 'fixing links in a note');
			return fail(failure.status, { fixLinksError: failure.data.error });
		}
		return { linksFixed: fixed > 0 };
	},

	/**
	 * Back to the default: a copy of a built-in skill goes to the recycle bin, where it can be
	 * restored, and the built-in skill is served again at once.
	 */
	resetDefault: async ({ params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const scope = siteScope(locals.user.id);
		let name: string;
		try {
			const note = await readNote(scope, params.path);
			const frontmatter = (await mountOf(scope, note.path))
				? null
				: (
						await analyzeInWorker(note.content, note.path, {
							logId: note.id,
							owner: locals.user.id,
							note: note.id
						})
					)?.frontmatter;
			const copy = frontmatter ? builtInCopyOf(note.path, note.content, frontmatter) : null;
			if (!copy) error(404, 'not_found');
			name = copy.name;
			await deleteNote(scope, note.path, { expectedId: note.id });
		} catch (err) {
			if (!(err instanceof NoteError)) throw err;
			return siteFailure(err, params.path, 'returning a skill to its default');
		}
		redirect(303, `${builtInSkillHref(name)}?reset`);
	},

	delete: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(deleteNoteSchema));
		const scope = siteScope(locals.user.id);
		let path;
		let bin: 'own' | 'share' | 'team';
		try {
			bin = await binOf(scope, params.path);
			path = (await deleteNote(scope, params.path, { expectedId: form.data.noteId })).path;
		} catch (err) {
			return siteFailure(err, params.path, 'deleting a note');
		}
		redirect(303, `${appPaths.notes}?${new URLSearchParams({ deleted: noteName(path), bin })}`);
	},

	save: async ({ request, params, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const data = await request.formData();
		const form = await superValidate(data, zod4(noteEditSchema));
		if (isStaleNoteId(data)) {
			return message<NoteSaveMessage>(form, { kind: 'conflict' }, { status: 409 });
		}
		if (!form.valid) return fail(400, { form });

		try {
			const result = await writeNote(siteScope(locals.user.id), params.path, form.data.content, {
				expectedVersion: form.data.version,
				expectedId: form.data.noteId
			});
			form.data.version = result.version;
			return message<NoteSaveMessage>(form, { kind: 'saved' });
		} catch (err) {
			noticeWhenSuspended(err);
			if (err instanceof NoteError && err.code === 'conflict') {
				return message<NoteSaveMessage>(form, { kind: 'conflict' }, { status: 409 });
			}
			// Moved or deleted elsewhere since the edit started: the edit keeps its text.
			if (err instanceof NoteError && err.code === 'not_found') {
				return message<NoteSaveMessage>(form, { kind: 'gone' }, { status: 404 });
			}
			if (err instanceof NoteError && err.code === 'too_large') {
				return message<NoteSaveMessage>(form, { kind: 'too_large' }, { status: 413 });
			}
			if (err instanceof NoteError && err.code === 'storage_full') {
				return message<NoteSaveMessage>(
					form,
					{ kind: 'storage_full', shared: err.inMount },
					{ status: 403 }
				);
			}
			// Another change of the note held its turn too long: nothing was stored, try again.
			if (err instanceof NoteError && err.code === 'busy') {
				return message<NoteSaveMessage>(form, { kind: 'busy' }, { status: 503 });
			}
			logger.error({ err, path: params.path }, 'saving a note from the site failed');
			return message<NoteSaveMessage>(form, { kind: 'error' }, { status: 500 });
		}
	}
};
