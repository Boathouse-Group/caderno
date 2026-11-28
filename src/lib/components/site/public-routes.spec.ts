import { readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTES, isPublicRoute } from './public-routes';

const ROUTES = join(process.cwd(), 'src', 'routes');

/** Every page's route id, from the `+page.svelte` files under src/routes. */
function pageRouteIds(dir = ROUTES): string[] {
	const ids: string[] = [];
	for (const entry of readdirSync(dir, { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) ids.push(...pageRouteIds(path));
		else if (entry.name === '+page.svelte') {
			const rel = relative(ROUTES, dir).split(sep).join('/');
			ids.push(rel ? `/${rel}` : '/');
		}
	}
	return ids;
}

describe('public routes', () => {
	it('names only pages that exist', () => {
		const pages = new Set(pageRouteIds());
		expect([...PUBLIC_ROUTES].filter((id) => !pages.has(id))).toEqual([]);
	});

	it('keeps the notebook, settings, consent and the flows in the app', () => {
		for (const id of [
			'/(notebook)/notes',
			'/(notebook)/notes/[...path]',
			'/(notebook)/folder/[...path]',
			'/(notebook)/search',
			'/settings/connections',
			'/connect',
			'/login',
			'/setup',
			'/email/unsubscribe/[token]',
			'/(notebook)/shared',
			'/(notebook)/trash'
		]) {
			expect(isPublicRoute(id), id).toBe(false);
		}
		// A page that does not exist is not public either.
		expect(isPublicRoute(null)).toBe(false);
	});

	it('puts the homepage, landing, legal and docs pages on the public site', () => {
		for (const id of ['/', '/precos', '/ligar/[client]', '/privacidade', '/ajuda/conector']) {
			expect(isPublicRoute(id), id).toBe(true);
		}
	});
});
