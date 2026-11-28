// A tiny OpenID Connect provider for the end-to-end tests, so sign-in with a provider is
// proved without Google or the network. It runs as its own process (Playwright starts it:
// `node tests/e2e/helpers/oidc-provider.ts`) and signs ID tokens with a key made at start.
// Its sign-in page lets the test choose the email, the name and whether the email counts
// as verified. Authorization code flow with PKCE (S256), client secret in the body or as
// HTTP Basic, nonce and `iss` in the redirect. Only for tests: it trusts whoever types.
import { createHash, createSign, generateKeyPairSync, randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';

const PORT = Number(process.env.OIDC_TEST_PORT ?? 5197);
const ISSUER = `http://127.0.0.1:${PORT}`;
const CLIENT_ID = process.env.OIDC_TEST_CLIENT_ID ?? 'e2e-client';
const CLIENT_SECRET = process.env.OIDC_TEST_CLIENT_SECRET ?? 'e2e-client-secret';

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const KID = randomBytes(8).toString('hex');
const JWK = { ...publicKey.export({ format: 'jwk' }), kid: KID, alg: 'RS256', use: 'sig' };

interface Identity {
	sub: string;
	email: string;
	email_verified: boolean;
	name: string;
}

interface PendingCode {
	redirectUri: string;
	challenge: string;
	nonce: string | null;
	scope: string;
	identity: Identity;
}

const codes = new Map<string, PendingCode>();
const accessTokens = new Map<string, Identity>();

const base64url = (data: Buffer | string) => Buffer.from(data).toString('base64url');

function signIdToken(claims: Record<string, unknown>): string {
	const header = base64url(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: KID }));
	const payload = base64url(JSON.stringify(claims));
	const signature = createSign('RSA-SHA256').update(`${header}.${payload}`).sign(privateKey);
	return `${header}.${payload}.${base64url(signature)}`;
}

function escapeHtml(value: string): string {
	return value.replace(
		/[&<>"']/g,
		(c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c
	);
}

async function readBody(req: IncomingMessage): Promise<URLSearchParams> {
	const chunks: Buffer[] = [];
	for await (const chunk of req) chunks.push(chunk as Buffer);
	return new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
}

function json(res: ServerResponse, status: number, body: unknown): void {
	res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
	res.end(JSON.stringify(body));
}

function discovery() {
	return {
		issuer: ISSUER,
		authorization_endpoint: `${ISSUER}/authorize`,
		token_endpoint: `${ISSUER}/token`,
		userinfo_endpoint: `${ISSUER}/userinfo`,
		jwks_uri: `${ISSUER}/jwks`,
		response_types_supported: ['code'],
		subject_types_supported: ['public'],
		id_token_signing_alg_values_supported: ['RS256'],
		scopes_supported: ['openid', 'email', 'profile'],
		token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
		code_challenge_methods_supported: ['S256'],
		claims_supported: ['sub', 'email', 'email_verified', 'name'],
		authorization_response_iss_parameter_supported: true
	};
}

/** The sign-in page: the test types the identity the provider will assert. */
function signInPage(res: ServerResponse, query: URLSearchParams): void {
	const hidden = [...query.entries()]
		.map(([k, v]) => `<input type="hidden" name="${escapeHtml(k)}" value="${escapeHtml(v)}">`)
		.join('');
	res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
	res.end(`<!doctype html><html lang="en"><head><title>Test provider</title></head><body>
<h1>Test provider</h1>
<form method="post" action="/authorize">${hidden}
<label>Email <input name="email" type="email" required></label>
<label>Name <input name="name"></label>
<label><input name="email_verified" type="checkbox" value="true" checked> Email verified</label>
<button type="submit">Continue</button>
</form></body></html>`);
}

function clientFrom(req: IncomingMessage, body: URLSearchParams): { id: string; secret: string } {
	const basic = req.headers.authorization?.match(/^Basic (.+)$/)?.[1];
	if (basic) {
		const [id, secret] = Buffer.from(basic, 'base64').toString('utf8').split(':');
		return { id: decodeURIComponent(id ?? ''), secret: decodeURIComponent(secret ?? '') };
	}
	return { id: body.get('client_id') ?? '', secret: body.get('client_secret') ?? '' };
}

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
	const url = new URL(req.url ?? '/', ISSUER);
	if (req.method === 'GET' && url.pathname === '/.well-known/openid-configuration') {
		return json(res, 200, discovery());
	}
	if (req.method === 'GET' && url.pathname === '/jwks') return json(res, 200, { keys: [JWK] });

	if (req.method === 'GET' && url.pathname === '/authorize') {
		const q = url.searchParams;
		if (q.get('client_id') !== CLIENT_ID) return json(res, 400, { error: 'unauthorized_client' });
		if (q.get('response_type') !== 'code' || !q.get('redirect_uri')) {
			return json(res, 400, { error: 'invalid_request' });
		}
		if (q.get('code_challenge_method') !== 'S256' || !q.get('code_challenge')) {
			return json(res, 400, { error: 'invalid_request', error_description: 'PKCE S256 required' });
		}
		return signInPage(res, q);
	}

	if (req.method === 'POST' && url.pathname === '/authorize') {
		const form = await readBody(req);
		const email = (form.get('email') ?? '').trim().toLowerCase();
		const redirectUri = form.get('redirect_uri') ?? '';
		if (form.get('client_id') !== CLIENT_ID || !email || !redirectUri) {
			return json(res, 400, { error: 'invalid_request' });
		}
		const code = randomBytes(16).toString('hex');
		codes.set(code, {
			redirectUri,
			challenge: form.get('code_challenge') ?? '',
			nonce: form.get('nonce'),
			scope: form.get('scope') ?? 'openid',
			identity: {
				// The same email is the same person at this provider.
				sub: createHash('sha256').update(email).digest('hex').slice(0, 24),
				email,
				email_verified: form.get('email_verified') === 'true',
				name: form.get('name')?.trim() || email.split('@')[0]
			}
		});
		const back = new URL(redirectUri);
		back.searchParams.set('code', code);
		const state = form.get('state');
		if (state) back.searchParams.set('state', state);
		back.searchParams.set('iss', ISSUER);
		res.writeHead(303, { location: back.href });
		return void res.end();
	}

	if (req.method === 'POST' && url.pathname === '/token') {
		const body = await readBody(req);
		const client = clientFrom(req, body);
		if (client.id !== CLIENT_ID || client.secret !== CLIENT_SECRET) {
			return json(res, 401, { error: 'invalid_client' });
		}
		const pending = codes.get(body.get('code') ?? '');
		codes.delete(body.get('code') ?? '');
		const verifier = body.get('code_verifier') ?? '';
		if (
			body.get('grant_type') !== 'authorization_code' ||
			!pending ||
			pending.redirectUri !== body.get('redirect_uri') ||
			base64url(createHash('sha256').update(verifier).digest()) !== pending.challenge
		) {
			return json(res, 400, { error: 'invalid_grant' });
		}
		const now = Math.floor(Date.now() / 1000);
		const accessToken = randomBytes(16).toString('hex');
		accessTokens.set(accessToken, pending.identity);
		return json(res, 200, {
			access_token: accessToken,
			token_type: 'Bearer',
			expires_in: 3600,
			scope: pending.scope,
			id_token: signIdToken({
				iss: ISSUER,
				aud: CLIENT_ID,
				iat: now,
				exp: now + 300,
				...(pending.nonce ? { nonce: pending.nonce } : {}),
				...pending.identity
			})
		});
	}

	if (req.method === 'GET' && url.pathname === '/userinfo') {
		const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1] ?? '';
		const identity = accessTokens.get(token);
		return identity ? json(res, 200, identity) : json(res, 401, { error: 'invalid_token' });
	}

	json(res, 404, { error: 'not_found' });
}

createServer((req, res) => {
	handle(req, res).catch((err: unknown) => {
		console.error(err);
		json(res, 500, { error: 'server_error' });
	});
}).listen(PORT, '127.0.0.1', () => {
	console.log(`test OpenID Connect provider at ${ISSUER}`);
});
