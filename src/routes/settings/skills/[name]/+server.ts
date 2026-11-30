import { resolve } from '$app/paths';
import { redirect } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

/** The editor of a built-in skill moved to the notebook view: old links open it there. */
export const GET: RequestHandler = ({ params }) =>
	redirect(308, resolve('/(notebook)/skills/[name]/edit', { name: params.name }));
