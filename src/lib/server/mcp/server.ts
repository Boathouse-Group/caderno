import { McpServer } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { ORIGIN } from '$app/env/private';
import { largeNoteKb } from '#lib/notes/limits.ts';
import { m } from '#lib/paraglide/messages.js';
import { logger } from '#lib/server/logger.ts';
import { NoteError, type Scope } from '#lib/server/notes/scope.ts';
import * as notes from '#lib/server/notes/workspace.ts';
import { namedPath } from '#lib/server/sharing/sharing.ts';
import { MAX_SEARCH_CHARS } from '#lib/server/notes/service.ts';
import { countedConnection, recordUsage } from '#lib/server/notes/history.ts';
import { noteUsageLine } from '#lib/server/plans/plans.ts';
import { accountLocale, sendFlowEmail } from '#lib/server/emails/engine.ts';
import {
	markFirstAgentNote,
	markFirstCall,
	markHabitIfLaterRead
} from '#lib/server/onboarding/milestones.ts';
import { sessionText, startSession } from '#lib/server/notes/session.ts';
import { getSkill, skillOrigin, type Skill } from '#lib/server/skills/skills.ts';
import { fence } from './fence';
import { connectorInstructions, type ListedMount } from './instructions';
import { attachSkillsExtension, INTERNAL_ERROR } from './skills-extension';

type ToolResult = {
	content: { type: 'text'; text: string }[];
	structuredContent?: Record<string, unknown>;
	isError?: boolean;
};

/**
 * Some clients (claude.ai among them) give the model only the structured content when a
 * result has one. Its `text` key therefore repeats the text result, so those clients get
 * the note text, the fences and the server's lines too.
 */
function text(value: string, structured: Record<string, unknown> = {}): ToolResult {
	return {
		content: [{ type: 'text', text: value }],
		structuredContent: { ...structured, text: value }
	};
}

/**
 * The line about the size of a large note, in the language of the person's account; null for any
 * other note, with no query. The note is stored by then, so a failure here only drops the line.
 */
async function largeNoteLine(scope: Scope, bytes: number): Promise<string | null> {
	const kb = largeNoteKb(bytes);
	if (kb === null) return null;
	try {
		const locale = await accountLocale(scope.actorId ?? scope.userId);
		return m.notes_large_agent({ kb }, { locale });
	} catch (err) {
		logger.warn({ err }, 'large note line left out');
		return null;
	}
}

async function run(tool: string, fn: () => Promise<ToolResult>): Promise<ToolResult> {
	try {
		return await fn();
	} catch (err) {
		if (err instanceof NoteError) {
			return { isError: true, content: [{ type: 'text', text: `${err.code}: ${err.message}` }] };
		}
		logger.error({ err, tool }, 'mcp tool failed');
		return { isError: true, content: [{ type: 'text', text: INTERNAL_ERROR }] };
	}
}

const path = z
	.string()
	.min(1)
	.describe("Note path relative to the notebook, e.g. 'projects/plan.md'");
const expectedVersion = z
	.number()
	.int()
	.min(0)
	.optional()
	.describe(
		'Version you last read. The call fails if the note changed since. Use 0 to require that the note does not exist yet.'
	);
const section = z
	.string()
	.optional()
	.describe(
		"Heading text of a section, e.g. 'Decisions'. Limits the operation to that section. When several headings have that text, give a path through parent headings, separated by ' > ', e.g. '2026-11-29 > Details'. read_note with outline=true gives the value for each heading."
	);

/** The server's line above an outline: what to pass as `section`. */
export const OUTLINE_HINT =
	'[To choose a section, pass its heading text as section, or the "section:" value when its line shows one. For a heading with "no section value", use old_text instead.]';

/** Above this, read_note returns the start of the note and asks for a section. */
export const MAX_RESULT_CHARS = 100_000;

export const READ_TOOLS = [
	'read_note',
	'list_notes',
	'list_folders',
	'list_tags',
	'get_note_metadata',
	'search_notes',
	'start_session',
	'list_skills',
	'get_skill'
] as const;
export const WRITE_TOOLS = [
	'write_note',
	'edit_note',
	'move_note',
	'delete_note',
	'move_folder',
	'delete_folder'
] as const;

/** The most notes a `delete_folder` reply lists, as many as `list_notes` gives. */
export const MAX_LISTED_NOTES = 500;

/**
 * Why `delete_folder` refuses a folder, the same for every cause: it must not tell a private or
 * shared folder the connection cannot see from a mark it can see.
 */
export const FOLDER_KEPT =
	'This connection cannot delete this folder. Nothing was changed. The answer is the same for every folder that is protected or shared, or that holds something protected, private or shared. In a folder others shared with the user or in the team space, it is also the answer for a folder with skills or a playbook the user may not change.';

/**
 * A refusal of `delete_folder` in the caller's own terms: the path as they wrote it (`namedPath`),
 * the same answer for a mount they do not have, and no note inside the folder named.
 */
async function folderRefusal(err: unknown, scope: Scope, path: string): Promise<unknown> {
	if (!(err instanceof NoteError)) return err;
	const named = JSON.stringify(await namedPath(scope, path));
	if (err.code === 'not_found') return new NoteError(err.code, () => `Folder not found: ${named}`);
	if (err.code === 'invalid_path') {
		return new NoteError(err.code, () => `Invalid folder path: ${named}`);
	}
	if (err.code === 'read_only' && err.reason !== 'access') {
		return new NoteError(err.code, FOLDER_KEPT);
	}
	return err;
}

/**
 * Ends every `move_note` reply, the same every time: it must not depend on which notes exist
 * outside what the connection can change.
 */
export const MOVE_LINKS_LEFT =
	'Links in notes this connection cannot change were left as they were. In a folder others shared with the user (not the team space), links by the note name alone were also left as they were. The person can fix links on the site, except in such a folder or where only team admins may change the note.';

/** Ends every `move_folder` reply, the same every time, for the reason of `MOVE_LINKS_LEFT`. */
export const FOLDER_LINKS_LEFT =
	'Links in notes this connection cannot change were left as they were. Links that start with @ and the name of the shared folder open it at every place.';

/** Why `move_folder` refuses a place in a protected folder, or a share that is in one. */
export const PLACE_PROTECTED =
	'A protected folder is in the way: this connection cannot put a shared folder in one or take one out. The user can do it on the site.';

/** A refusal of `move_folder` that names the protected folder as a folder, and not as a note in it. */
function placeRefusal(err: unknown): unknown {
	const isProtected = err instanceof NoteError && err.reason === 'protected';
	return isProtected ? new NoteError('read_only', PLACE_PROTECTED, 'protected') : err;
}

/**
 * Annotations of every read tool. Every hint is explicit: some clients (Google's among them)
 * read a missing `destructiveHint` as true, and ChatGPT requires all of them.
 */
const READ_ONLY = {
	readOnlyHint: true,
	destructiveHint: false,
	idempotentHint: true,
	openWorldHint: false
} as const;

/** One server per request, bound to the caller's scope and the skills it can see. */
export function buildMcpServer(
	scope: Scope,
	skills: Skill[],
	shared: ListedMount[] = []
): McpServer {
	const server = new McpServer(
		{
			name: PUBLIC_APP_NAME,
			title: PUBLIC_APP_NAME,
			version: '0.1.0',
			websiteUrl: ORIGIN,
			icons: [
				{ src: new URL('/icon.svg', ORIGIN).href, mimeType: 'image/svg+xml' },
				{ src: new URL('/icon-512.png', ORIGIN).href, mimeType: 'image/png', sizes: ['512x512'] }
			]
		},
		{ instructions: connectorInstructions(scope, skills, shared) }
	);
	attachSkillsExtension(server, scope);

	// Successful calls of a connection are counted per day for the activity view.
	const counted = countedConnection(scope);
	// `created` is the path of a new note in the person's own notebook, once `fn` has made one.
	const exec = async (
		tool: string,
		fn: () => Promise<ToolResult>,
		created: () => string | null = () => null
	): Promise<ToolResult> => {
		const result = await run(tool, fn);
		if (counted && !result.isError) {
			const kind = (READ_TOOLS as readonly string[]).includes(tool) ? 'read' : 'write';
			const person = scope.actorId ?? scope.userId;
			const path = created();
			void Promise.all([
				recordUsage(counted, kind),
				markFirstCall(person),
				kind === 'read' ? markHabitIfLaterRead(person) : null,
				path !== null
					? markFirstAgentNote(person, path).then((first) =>
							first ? sendFlowEmail(person, 'A5', { params: { path } }) : false
						)
					: null
			]).catch((err: unknown) => logger.warn({ err }, 'usage not recorded'));
		}
		return result;
	};

	server.registerTool(
		'start_session',
		{
			title: 'Start a session on a topic',
			description:
				'Call this first when a conversation is about a project or topic. Returns, in one call, the folder that matches the topic, its index note, its playbook when it has one, the rules (skills) for that folder, its recently changed notes, the folders other people shared that are in it and the index of general skills.',
			inputSchema: z.object({
				topic: z
					.string()
					.min(1)
					.describe("The project or topic, e.g. 'Restaurant' or 'Work/Hiring'")
			}),
			annotations: READ_ONLY
		},
		async ({ topic }) =>
			exec('start_session', async () => {
				const s = await startSession(scope, topic);
				return text(sessionText(s), {
					folder: s.folder,
					index: s.index?.path ?? null,
					playbook: s.playbook,
					rules: s.rules.map((r) => r.path),
					recent: s.recent.map((n) => n.path),
					shared: s.shared.map((f) => f.path)
				});
			})
	);

	server.registerTool(
		'list_skills',
		{
			title: 'List skills',
			description:
				"List the skills you can use: instructions for you, each labelled with its source. Built-in ones; the person's own (in Skills/ and per-folder rules in <folder>/Skills/); skills of folders other people shared, once the person accepted them; and the skills of the person's team.",
			inputSchema: z.object({}),
			annotations: READ_ONLY
		},
		async () =>
			exec('list_skills', () => {
				const lines = skills.map(
					(k) => `- ${k.name} [${skillOrigin(k)}]: ${k.description.replace(/\s+/g, ' ')}`
				);
				return Promise.resolve(
					text(lines.join('\n') || '(no skills)', {
						skills: skills.map(({ name, description, kind, folder, path, source, sourceName }) => ({
							name,
							description,
							kind,
							folder,
							path,
							source,
							sourceName
						}))
					})
				);
			})
	);

	server.registerTool(
		'get_skill',
		{
			title: 'Read a skill',
			description:
				'Read a skill by its name (or by its note path when two share a name). Follow it.',
			inputSchema: z.object({ name: z.string().min(1) }),
			annotations: READ_ONLY
		},
		async ({ name }) =>
			exec('get_skill', async () => {
				const k = await getSkill(scope, name);
				return text(`[skill: ${k.name} | source: ${skillOrigin(k)}]\n\n# ${k.name}\n\n${k.body}`, {
					name: k.name,
					kind: k.kind,
					path: k.path,
					source: k.source,
					sourceName: k.sourceName
				});
			})
	);

	server.registerTool(
		'read_note',
		{
			title: 'Read a note',
			description:
				'Read a note. For long notes, call first with outline=true to get the headings and the section value of each one, then read only the section you need.',
			inputSchema: z.object({
				path,
				section,
				outline: z.boolean().optional().describe('Return only the list of headings')
			}),
			annotations: READ_ONLY
		},
		async ({ path, section, outline }) =>
			exec('read_note', async () => {
				const r = await notes.readNote(scope, path, { section, outline });
				const meta = { path: r.path, version: r.version, updatedAt: r.updatedAt.toISOString() };
				// The server's own lines (path, version, a cut) come before the fenced note text.
				const header = `[path: ${JSON.stringify(r.path)} | version: ${r.version}${r.section ? ` | section: ${JSON.stringify(r.section)}` : ''}]`;
				if (r.outline) {
					const lines = r.outline.map((h) => {
						const choose =
							h.section === null
								? ', no section value: use old_text'
								: h.section === h.text
									? ''
									: `, section: ${JSON.stringify(h.section)}`;
						return `${'  '.repeat(h.depth - 1)}- ${h.text} (line ${h.line}${choose})`;
					});
					return text(
						lines.length
							? `${header}\n${OUTLINE_HINT}\n${fence('note headings', lines.join('\n'))}`
							: `${header}\n(no headings)`,
						{ ...meta, outline: r.outline }
					);
				}
				// Clients cap tool results (Claude: about 150 000 characters); long notes are read by section.
				if (r.content.length > MAX_RESULT_CHARS) {
					const cut = r.content.slice(0, MAX_RESULT_CHARS);
					return text(
						`${header}\n[cut at ${MAX_RESULT_CHARS} of ${r.content.length} characters: call read_note with outline=true, then read the section you need]\n${fence('note content', cut)}`,
						{ ...meta, truncated: true }
					);
				}
				return text(`${header}\n${fence('note content', r.content)}`, meta);
			})
	);

	server.registerTool(
		'list_notes',
		{
			title: 'List notes',
			description:
				'List notes with modification dates. Filter by folder, name (substring of the path), tag or modified_after. Returns up to 100 notes by default.',
			inputSchema: z.object({
				folder: z.string().optional(),
				name: z.string().optional(),
				tag: z.string().optional(),
				modified_after: z
					.string()
					.optional()
					.describe("ISO date, e.g. '2026-03-25' or '2026-03-25T10:00'"),
				sort_by: z.enum(['name', 'modified']).optional(),
				limit: z.number().int().min(1).max(500).optional()
			}),
			annotations: READ_ONLY
		},
		async (args) =>
			exec('list_notes', async () => {
				const modifiedAfter = args.modified_after ? new Date(args.modified_after) : undefined;
				if (modifiedAfter && Number.isNaN(modifiedAfter.getTime())) {
					throw new NoteError('invalid_request', 'modified_after is not a valid date');
				}
				const rows = await notes.listNotes(scope, {
					folder: args.folder,
					name: args.name,
					tag: args.tag,
					modifiedAfter,
					sortBy: args.sort_by,
					limit: args.limit
				});
				const lines = rows.map((r) => `- ${r.updatedAt.toISOString().slice(0, 16)} ${r.path}`);
				return text(lines.length ? fence('note list', lines.join('\n')) : '(no notes)', {
					notes: rows
				});
			})
	);

	server.registerTool(
		'list_folders',
		{
			title: 'List folders',
			description:
				"List the folders this connection can see, with note counts. A folder that other people shared with the user always has the path @name. When it is inside one of the user's own folders, '[in folder/]' after the path says which one.",
			inputSchema: z.object({}),
			annotations: READ_ONLY
		},
		async () =>
			exec('list_folders', async () => {
				const rows = await notes.listFolders(scope);
				const lines = rows.map(({ path, notes, isProtected, shared }) => {
					const place = shared?.root === path && shared.place ? ` [in ${shared.place}/]` : '';
					return `- ${path}/ (${notes})${isProtected ? ' [read-only]' : ''}${place}`;
				});
				return text(lines.length ? fence('folder list', lines.join('\n')) : '(no folders)', {
					folders: rows
				});
			})
	);

	server.registerTool(
		'list_tags',
		{
			title: 'List tags',
			description: 'List tags used in the notes this connection can see, most used first.',
			inputSchema: z.object({}),
			annotations: READ_ONLY
		},
		async () =>
			exec('list_tags', async () => {
				const rows = await notes.listTags(scope);
				const lines = rows.map((t) => `- #${t.tag} (${t.count})`);
				return text(lines.length ? fence('tag list', lines.join('\n')) : '(no tags)', {
					tags: rows
				});
			})
	);

	server.registerTool(
		'get_note_metadata',
		{
			title: 'Note details',
			description:
				'Metadata of a note without its content: front matter, tags, outgoing links, backlinks, headings, size, version and dates. Outgoing links are in two lists. links.resolved has the paths of the notes that the links open for you. links.unresolved has the link targets as written that open no note for you: the note does not exist or you cannot see it, and the result does not tell you which. When metadataPending is true, the note could not be parsed now: headings is empty, and front matter, tags and links can be out of date or empty. Ask again in a few minutes.',
			inputSchema: z.object({ path }),
			annotations: READ_ONLY
		},
		async ({ path }) =>
			exec('get_note_metadata', async () => {
				const meta = await notes.getNoteMetadata(scope, path);
				// Front matter, tags, links and headings are written by people: data, fenced.
				return text(fence('note metadata', JSON.stringify(meta, null, 1)), {
					result: meta as unknown as Record<string, unknown>
				});
			})
	);

	server.registerTool(
		'search_notes',
		{
			title: 'Search notes',
			description:
				"Search note text and paths. Returns each note's path, its description when the note has one (the description key of its front matter: one sentence that says what the note holds), and a short plain-text excerpt around the matches, each match between **. Every star and backslash of the text comes escaped (\\* and \\\\), so ** only marks a match. Use the descriptions to choose which notes to read.",
			inputSchema: z.object({
				query: z
					.string()
					.min(1)
					.max(MAX_SEARCH_CHARS)
					.describe('Words to search. Use quotes for a phrase, - to exclude a word.'),
				limit: z.number().int().min(1).max(100).optional()
			}),
			annotations: READ_ONLY
		},
		async ({ query, limit }) =>
			exec('search_notes', async () => {
				const hits = await notes.searchNotes(scope, query, limit);
				const lines = hits.map(
					(h) =>
						`- ${h.path}\n${h.description ? `  description: ${h.description}\n` : ''}  ${h.excerpt}`
				);
				return text(lines.length ? fence('search results', lines.join('\n')) : '(no matches)', {
					hits: hits.map(({ path, description, excerpt }) => ({
						path,
						...(description ? { description } : {}),
						excerpt
					}))
				});
			})
	);

	if (!scope.canWrite) return server;

	server.registerTool(
		'write_note',
		{
			title: 'Write a note',
			description:
				'Create a note, or replace the whole content of an existing one. Read first if you need to keep existing content; prefer edit_note for changes.',
			inputSchema: z.object({
				path,
				content: z.string().describe('Full markdown content of the note'),
				expected_version: expectedVersion
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ path, content, expected_version }) => {
			let created: string | null = null;
			return exec(
				'write_note',
				async () => {
					const { bytes, own, ...r } = await notes.writeNote(scope, path, content, {
						expectedVersion: expected_version
					});
					if (r.created && own) created = r.path;
					// A factual line once the notebook nears its plan limit (own notes only).
					const usage = created === null ? null : await noteUsageLine(scope.userId);
					const largeNote = await largeNoteLine(scope, bytes);
					const summary = `${r.created ? 'Created' : 'Updated'} ${r.path} (version ${r.version})`;
					const lines = [summary, usage, largeNote].filter((line) => line !== null);
					return text(lines.join('\n'), { ...r, usage, largeNote });
				},
				() => created
			);
		}
	);

	server.registerTool(
		'edit_note',
		{
			title: 'Edit a note',
			description:
				"Change part of a note. 'append' (default) adds to the end, 'prepend' adds after the front matter, 'replace' swaps old_text (must match exactly once) with content. With section, the operation applies to that section; 'replace' with a section and no old_text replaces the section body. A heading that appears more than once needs its path as section (see section).",
			inputSchema: z.object({
				path,
				content: z.string().describe('Text to add, or the replacement'),
				operation: z.enum(['append', 'prepend', 'replace']).optional(),
				old_text: z.string().optional().describe('For replace: exact text to swap'),
				section,
				expected_version: expectedVersion
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: false,
				openWorldHint: false
			}
		},
		async (args) =>
			exec('edit_note', async () => {
				const { bytes, ...r } = await notes.editNote(scope, args.path, {
					operation: args.operation ?? 'append',
					content: args.content,
					oldText: args.old_text,
					section: args.section,
					expectedVersion: args.expected_version
				});
				const largeNote = await largeNoteLine(scope, bytes);
				const summary = `Updated ${r.path} (version ${r.version})`;
				return text(largeNote ? `${summary}\n${largeNote}` : summary, { ...r, largeNote });
			})
	);

	server.registerTool(
		'move_note',
		{
			title: 'Move or rename a note',
			description:
				'Move or rename a note. Creates destination folders. Wikilinks that point to the note are updated in the notes this connection can change. In a shared folder (not the team space), links by the note name alone are not updated.',
			inputSchema: z.object({
				from: z.string().min(1).describe("Current path, e.g. 'daily/old-name.md'"),
				to: z.string().min(1).describe("New path, e.g. 'projects/new-name.md'")
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: false,
				openWorldHint: false
			}
		},
		async ({ from, to }) =>
			exec('move_note', async () => {
				const r = await notes.moveNote(scope, from, to);
				const links = r.updatedLinks.length
					? ` Links updated in: ${r.updatedLinks.join(', ')}.`
					: '';
				return text(`Moved ${r.from} to ${r.to}.${links} ${MOVE_LINKS_LEFT}`, { ...r });
			})
	);

	server.registerTool(
		'delete_note',
		{
			title: 'Delete a note',
			description: 'Move a note to the recycle bin. The user can restore it from the site.',
			inputSchema: z.object({ path }),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ path }) =>
			exec('delete_note', async () => {
				const r = await notes.deleteNote(scope, path);
				return text(`Moved ${r.path} to the recycle bin.`, { ...r });
			})
	);

	server.registerTool(
		'move_folder',
		{
			title: 'Move a shared folder',
			description:
				"Put a folder that other people shared with the user in one of the user's own folders, or back at the top of the notebook. Only the place in the user's notebook changes: the path stays @name, the people who share the folder see no difference, and its notes stay as they are. Wikilinks that name the shared folder by the place it leaves are updated in the user's notes that this connection can change. It does not move the user's own folders, the team space, or a folder inside a shared folder.",
			inputSchema: z.object({
				folder: z
					.string()
					.min(1)
					.describe("Path of the shared folder, as list_folders gives it, e.g. '@Garden'"),
				into: z
					.string()
					.describe(
						"The user's own folder to put it in, e.g. 'projects'. It must exist. Use an empty string for the top of the notebook."
					)
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: false,
				openWorldHint: false
			}
		},
		async ({ folder, into }) =>
			exec('move_folder', async () => {
				const r = await notes.moveFolder(scope, folder, into).catch((err: unknown) => {
					throw placeRefusal(err);
				});
				const links = r.updatedLinks.length
					? ` Links updated in: ${r.updatedLinks.join(', ')}.`
					: '';
				const where = r.place === null ? 'at the top of the notebook' : `in the folder ${r.place}`;
				return text(
					`${r.path} is ${where} now. Its path is still ${r.path}.${links} ${FOLDER_LINKS_LEFT}`,
					{ ...r }
				);
			})
	);

	server.registerTool(
		'delete_folder',
		{
			title: 'Delete a folder',
			description:
				'Delete a folder. By default it deletes only an empty folder: when the folder holds notes or sub-folders, nothing changes and the error says how many. With recursive=true, every note in the folder and its sub-folders goes to the recycle bin, then the folders are deleted, and the reply lists the notes. Use recursive only when the user asked to delete the content. The notes can be restored from the site. A folder that other people shared with the user is never deleted: when it is in the deleted folder, it goes back to the top of the notebook, and the reply names it. When this connection sees a shared folder only in the folder to delete, nothing changes. A folder stays when its last note is moved or deleted, until it is deleted with this tool or on the site.',
			inputSchema: z.object({
				path: z
					.string()
					.min(1)
					.describe("Folder path relative to the notebook, e.g. 'projects/old'"),
				recursive: z
					.boolean()
					.optional()
					.describe(
						'Delete the folder with everything in it. Its notes go to the recycle bin. Default: false'
					)
			}),
			annotations: {
				readOnlyHint: false,
				destructiveHint: true,
				idempotentHint: true,
				openWorldHint: false
			}
		},
		async ({ path, recursive }) =>
			exec('delete_folder', async () => {
				const r = await notes
					.deleteFolder(scope, path, { emptyOnly: !recursive })
					.catch(async (err: unknown) => {
						throw await folderRefusal(err, scope, path);
					});
				const total = r.deleted.length;
				const listed = r.deleted.slice(0, MAX_LISTED_NOTES);
				const { returned } = r;
				const structured = {
					path: r.path,
					deleted: total,
					notes: listed,
					...(returned.length > 0 && { returned })
				};
				const list = (what: string, paths: string[]) =>
					fence(what, paths.map((p) => `- ${p}`).join('\n'));
				let reply = `Deleted the folder ${r.path}.`;
				if (total > 0) {
					const moved = `Moved ${total} ${total === 1 ? 'note' : 'notes'} to the recycle bin`;
					const heading =
						total > listed.length ? `${moved}. The first ${listed.length}:` : `${moved}:`;
					reply += ` ${heading}\n${list('note list', listed)}`;
				}
				if (returned.length > 0) {
					reply += `\nShared folders that were in it and are at the top of the notebook now:\n${list('folder list', returned)}`;
				}
				return text(reply, structured);
			})
	);

	return server;
}
