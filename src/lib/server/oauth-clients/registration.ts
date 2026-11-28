/** Better Auth's dynamic client registration endpoint. */
export const REGISTRATION_PATH = '/api/auth/oauth2/register';

/**
 * Dynamic registration is always anonymous: Better Auth makes the new client the signed-in
 * person's own when the request carries a session, and a browser's cookie must not do that
 * (only manual clients from the settings belong to a person). A registration request loses
 * its cookie; every other request is returned as it came.
 */
export function anonymousRegistration(request: Request, pathname: string): Request {
	if (pathname !== REGISTRATION_PATH) return request;
	const headers = new Headers(request.headers);
	headers.delete('cookie');
	return new Request(request, { headers });
}
