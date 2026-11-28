/**
 * Pages a sign-in may continue to, asked for with `?next=` on the sign-in page. Only these,
 * so the parameter can never send someone to another site.
 */
const NEXT_PATHS: ReadonlySet<string> = new Set(['/settings/team']);

/** The page the sign-in continues to, when the query asks for one that is allowed. */
export function signInNext(url: URL): string | null {
	const next = url.searchParams.get('next');
	return next !== null && NEXT_PATHS.has(next) ? next : null;
}
