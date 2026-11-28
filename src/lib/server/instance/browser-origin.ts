/** The first value of a header a proxy may have appended to (`a.example, b.internal`). */
function first(request: Request, name: string): string | null {
	return request.headers.get(name)?.split(',')[0].trim() || null;
}

/** The host the browser used: a proxy that rewrites Host passes the original in X-Forwarded-Host. */
export function browserHost(request: Request, url: URL): string {
	return first(request, 'x-forwarded-host') ?? first(request, 'host') ?? url.host;
}

/** The address the browser used, which may differ from ORIGIN before the wizard saves it. */
export function browserOrigin(request: Request, url: URL): string {
	const proto = first(request, 'x-forwarded-proto') ?? url.protocol.replace(':', '');
	return `${proto}://${browserHost(request, url)}`;
}

export const isSetupPath = (path: string) => path === '/setup' || path.startsWith('/setup/');

/**
 * Whether the public address in the form may be saved. The running address always may. Any
 * other needs `proof`, the boot id read from `<address>/healthz`: it equals `bootId` only
 * when that address reaches this very process. A wrong address would restart the app where
 * nobody can reach it, and the real address would then refuse every form.
 */
export function addressAccepted(
	address: string,
	runningOrigin: string,
	proof: string,
	bootId: string
): boolean {
	return new URL(address).origin === runningOrigin || (proof !== '' && proof === bootId);
}

/**
 * Whether a form post comes from the site it is posted to. `url` comes from ORIGIN, and the
 * setup wizard may be opened at another address before its public address is saved, so on
 * setup paths the Origin is also compared with the address the browser used.
 */
export function isSameOrigin(request: Request, url: URL): boolean {
	const origin = request.headers.get('origin');
	if (origin === url.origin) return true;
	if (!origin || !isSetupPath(url.pathname)) return false;
	return URL.parse(origin)?.host === browserHost(request, url);
}
