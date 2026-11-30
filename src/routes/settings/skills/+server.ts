import { redirect } from '@sveltejs/kit';
import { folderHref } from '#lib/notes/href.ts';
import { SKILLS_FOLDER } from '#lib/notes/skills.ts';
import type { RequestHandler } from './$types';

/** The skills left the settings: old links and bookmarks open the root Skills folder. */
export const GET: RequestHandler = () => redirect(308, folderHref(SKILLS_FOLDER));
