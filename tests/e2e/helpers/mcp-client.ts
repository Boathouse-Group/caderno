import {
	Client,
	StreamableHTTPClientTransport,
	UnauthorizedError,
	type OAuthClientProvider,
	type OAuthDiscoveryState
} from '@modelcontextprotocol/client';

type DiscoveryState = OAuthDiscoveryState;

type Provider = OAuthClientProvider;
type Stored<K extends keyof Provider> = Provider[K] extends (...args: never[]) => infer R
	? Awaited<R>
	: never;

/**
 * An in-memory OAuth client, as a desktop MCP client would be: it registers itself
 * dynamically, uses PKCE, and hands the authorization URL to a browser.
 */
export class BrowserOAuthProvider implements OAuthClientProvider {
	private info: Stored<'clientInformation'>;
	private stored: Stored<'tokens'>;
	private verifier = '';
	authorizationUrl: URL | null = null;
	private readonly callbackUrl: string;
	private readonly clientName: string;

	constructor(callbackUrl: string, clientName: string) {
		this.callbackUrl = callbackUrl;
		this.clientName = clientName;
	}

	get redirectUrl(): string {
		return this.callbackUrl;
	}

	get clientMetadata() {
		return {
			client_name: this.clientName,
			redirect_uris: [this.callbackUrl],
			grant_types: ['authorization_code', 'refresh_token'],
			response_types: ['code'],
			token_endpoint_auth_method: 'none'
		};
	}

	clientInformation() {
		return this.info;
	}
	saveClientInformation(info: NonNullable<Stored<'clientInformation'>>) {
		this.info = info;
	}
	tokens() {
		return this.stored;
	}
	saveTokens(tokens: NonNullable<Stored<'tokens'>>) {
		this.stored = tokens;
	}
	redirectToAuthorization(url: URL) {
		this.authorizationUrl = url;
	}
	private discovery: DiscoveryState | undefined;
	saveDiscoveryState(state: DiscoveryState) {
		this.discovery = state;
	}
	discoveryState() {
		return this.discovery;
	}
	saveCodeVerifier(verifier: string) {
		this.verifier = verifier;
	}
	codeVerifier() {
		return this.verifier;
	}
}

export async function connect(serverUrl: URL, provider: BrowserOAuthProvider): Promise<Client> {
	const client = new Client({ name: 'e2e-test-client', version: '1.0.0' });
	await client.connect(new StreamableHTTPClientTransport(serverUrl, { authProvider: provider }));
	return client;
}

/** Connects with an API token, as a script or automation would. */
export async function connectWithToken(serverUrl: URL, token: string): Promise<Client> {
	const client = new Client({ name: 'e2e-token-client', version: '1.0.0' });
	await client.connect(
		new StreamableHTTPClientTransport(serverUrl, {
			requestInit: { headers: { Authorization: `Bearer ${token}` } }
		})
	);
	return client;
}

/** Starts the flow: returns the authorization URL the user must open, or null if already authorized. */
export async function startAuthorization(
	serverUrl: URL,
	provider: BrowserOAuthProvider
): Promise<URL> {
	try {
		await connect(serverUrl, provider);
	} catch (err) {
		if (!(err instanceof UnauthorizedError)) throw err;
	}
	if (!provider.authorizationUrl) throw new Error('The client was not asked to authorize');
	return provider.authorizationUrl;
}

export async function finishAuthorization(
	serverUrl: URL,
	provider: BrowserOAuthProvider,
	callback: URL
): Promise<void> {
	const transport = new StreamableHTTPClientTransport(serverUrl, { authProvider: provider });
	await transport.finishAuth(callback.searchParams);
}

export function textOf(result: unknown): string {
	const content = (result as { content?: { type: string; text?: string }[] }).content ?? [];
	return content
		.filter((c) => c.type === 'text')
		.map((c) => c.text)
		.join('\n');
}
