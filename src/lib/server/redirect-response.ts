/**
 * The answer to a redirect thrown from a request hook, in the form SvelteKit gives it: JSON for
 * a page's data (`__data.json`) and for an enhanced form post, which the client follows itself,
 * and a plain redirect for everything else. SvelteKit builds that answer after the hooks have
 * run, so a hook that must set headers on it builds it here instead.
 */
export function redirectResponse(
	event: { isDataRequest: boolean; request: Request },
	redirect: { status: number; location: string }
): Response {
	const { status, location } = redirect;
	if (event.isDataRequest || isEnhancedFormPost(event.request)) {
		return Response.json(
			{ type: 'redirect', status, location },
			{ headers: { 'cache-control': 'private, no-store' } }
		);
	}
	return new Response(null, { status, headers: { location } });
}

/** A form post by `use:enhance`, which asks for JSON and says so. */
function isEnhancedFormPost(request: Request): boolean {
	return (
		request.method === 'POST' &&
		request.headers.get('x-sveltekit-action') === 'true' &&
		(request.headers.get('accept') ?? '').includes('application/json')
	);
}
