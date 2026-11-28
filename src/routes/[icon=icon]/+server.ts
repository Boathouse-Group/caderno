import { error } from '@sveltejs/kit';
import { iconResponse } from '#lib/server/icons.ts';
import type { RequestHandler } from './$types';

/**
 * The brand's icons at the root (`/favicon.ico`, `/favicon.svg`, `/icon-192.png` and the rest of
 * `ICON_TYPES`), the ones a crawler or a directory fetches. A route, not a file in `static/`,
 * so that APP_ICON_DIR can replace them.
 */
export const GET: RequestHandler = async ({ params }) => {
	const response = await iconResponse(params.icon);
	if (!response) error(404, 'Not found');
	return response;
};
