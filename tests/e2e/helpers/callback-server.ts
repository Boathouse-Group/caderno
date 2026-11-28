import { createServer, type Server } from 'node:http';

/**
 * A loopback HTTP server that receives the OAuth redirect, like a desktop MCP client does.
 * Playwright cannot intercept a navigation that comes from a server redirect, so the
 * callback needs a real listener.
 */
export class CallbackServer {
	readonly url: string;
	private server: Server | null = null;
	private waiters: ((url: URL) => void)[] = [];
	private readonly port: number;

	constructor(port: number) {
		this.port = port;
		this.url = `http://127.0.0.1:${port}/callback`;
	}

	async start(): Promise<void> {
		this.server = createServer((req, res) => {
			const url = new URL(req.url ?? '/', this.url);
			res.writeHead(200, { 'content-type': 'text/plain' });
			res.end('You can close this window.');
			if (url.pathname === '/callback') this.waiters.splice(0).forEach((resolve) => resolve(url));
		});
		await new Promise<void>((resolve) => this.server!.listen(this.port, '127.0.0.1', resolve));
	}

	/** Resolves with the next callback URL the browser lands on. */
	next(timeoutMs = 15_000): Promise<URL> {
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => reject(new Error('No OAuth callback received')), timeoutMs);
			this.waiters.push((url) => {
				clearTimeout(timer);
				resolve(url);
			});
		});
	}

	async stop(): Promise<void> {
		await new Promise<void>((resolve) =>
			this.server ? this.server.close(() => resolve()) : resolve()
		);
	}
}
