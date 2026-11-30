/**
 * The public site: the pages that present the app to people who do not use it yet. They carry
 * the full footer. Every other page (the notebook, settings, consent, sign-in and the other
 * flows) is the app and carries the short one. See wiki/features/design-system.md.
 */
export const PUBLIC_ROUTES: ReadonlySet<string> = new Set([
	'/',
	'/ajuda/conector',
	'/comparar',
	'/consultores',
	'/convite/[code]',
	'/empresas',
	'/equipas',
	'/fundadores',
	'/ligar/[client]',
	'/migrar',
	'/modelos/[name]',
	'/precos',
	'/privacidade',
	'/self-hosted',
	'/termos',
	'/usos/projetos',
	'/usos/trabalho',
	'/voltar'
]);

/** Whether a route id (SvelteKit's `page.route.id`) is part of the public site. */
export function isPublicRoute(routeId: string | null): boolean {
	return routeId !== null && PUBLIC_ROUTES.has(routeId);
}
