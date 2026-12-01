import { error } from '@sveltejs/kit';
import { noteNameFromPath } from '#lib/markdown/extract.ts';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import { attachmentName } from '#lib/server/notes/transfer.ts';
import { readNote } from '#lib/server/notes/workspace.ts';
import type { RequestHandler } from './$types';

/** One note as a markdown file. */
export const GET: RequestHandler = async ({ params, locals }) => {
	if (!locals.user) error(401, 'not_signed_in');
	try {
		const note = await readNote(siteScope(locals.user.id), params.path);
		const filename = `${noteNameFromPath(note.path)}.md`;
		return new Response(note.content, {
			headers: {
				'content-type': 'text/markdown; charset=utf-8',
				'content-disposition': attachmentName(filename),
				'cache-control': 'no-store'
			}
		});
	} catch (err) {
		if (err instanceof NoteError) error(404, 'not_found');
		throw err;
	}
};
