// A stand-in for PostHog in the end-to-end tests, so what the app would send is checked without
// the network. It runs as its own process (Playwright starts it: `node
// tests/e2e/helpers/fake-posthog.ts`) and keeps every request it receives, decompressed, for
// the tests to read at `GET /__captured`. Its project configuration turns on everything a
// project can turn on (console logs, network bodies and headers, canvas, heatmaps, dead clicks,
// exceptions, no masking), so the tests prove that the app's own settings win.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { gunzipSync } from 'node:zlib';

const PORT = Number(process.env.FAKE_POSTHOG_PORT ?? 5198);

export interface Captured {
	method: string;
	path: string;
	query: string;
	/** The body as text, with every gzip layer (the request's and the recording's) undone. */
	body: string;
}

const captured: Captured[] = [];

const GZIP = [0x1f, 0x8b];
const isGzip = (bytes: Buffer) => bytes.length > 2 && bytes[0] === GZIP[0] && bytes[1] === GZIP[1];

/** The body as text: gzip and base64 (a beacon's form) undone. */
function decodeBody(raw: Buffer): string {
	if (isGzip(raw)) return gunzipSync(raw).toString('utf8');
	const text = raw.toString('utf8');
	const form = /^data=([\s\S]*)$/.exec(text);
	const candidate = form ? decodeURIComponent(form[1]) : text;
	if (/^[A-Za-z0-9+/=\s]{8,}$/.test(candidate)) {
		const bytes = Buffer.from(candidate, 'base64');
		if (isGzip(bytes)) return gunzipSync(bytes).toString('utf8');
		const decoded = bytes.toString('utf8');
		if (/^[[{]/.test(decoded)) return decoded;
	}
	return text;
}

/** A recording's compressed parts are gzip bytes in a latin1 string: they are expanded too. */
function expand(value: unknown): unknown {
	if (typeof value === 'string') {
		const bytes = Buffer.from(value, 'latin1');
		if (!isGzip(bytes)) return value;
		try {
			return expand(JSON.parse(gunzipSync(bytes).toString('utf8')));
		} catch {
			return value;
		}
	}
	if (Array.isArray(value)) return value.map(expand);
	if (value && typeof value === 'object') {
		return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v)]));
	}
	return value;
}

function readAll(req: IncomingMessage): Promise<Buffer> {
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		req.on('data', (chunk: Buffer) => chunks.push(chunk));
		req.on('end', () => resolve(Buffer.concat(chunks)));
		req.on('error', reject);
	});
}

function json(res: ServerResponse, status: number, body: unknown): void {
	res.writeHead(status, { 'content-type': 'application/json' });
	res.end(JSON.stringify(body));
}

/** A project with every setting on that could send a person's content. */
const remoteConfig = {
	supportedCompression: ['gzip', 'gzip-js'],
	autocapture_opt_out: false,
	capturePerformance: { network_timing: true, web_vitals: true },
	analytics: { endpoint: '/i/v0/e/' },
	elementsChainAsString: true,
	errorTracking: { autocaptureExceptions: true },
	autocaptureExceptions: true,
	logs: { captureConsoleLogs: true },
	sessionRecording: {
		endpoint: '/s/',
		consoleLogRecordingEnabled: true,
		recordCanvas: true,
		networkPayloadCapture: { recordBody: true, recordHeaders: true },
		masking: { maskAllInputs: false, maskTextSelector: null, maskAllElementAttributes: false }
	},
	heatmaps: true,
	captureDeadClicks: true,
	surveys: false,
	productTours: false,
	toolbarParams: {},
	toolbarVersion: 'toolbar',
	isAuthenticated: false,
	siteApps: [],
	hasFeatureFlags: false,
	defaultIdentifiedOnly: true
};

async function handle(req: IncomingMessage, res: ServerResponse): Promise<void> {
	const url = new URL(req.url ?? '/', `http://127.0.0.1:${PORT}`);
	if (url.pathname === '/__health') return json(res, 200, { ok: true });
	if (url.pathname === '/__captured') return json(res, 200, captured);
	if (url.pathname === '/__reset') {
		captured.length = 0;
		return json(res, 200, { ok: true });
	}
	const raw = await readAll(req);
	let body = decodeBody(raw);
	try {
		body = JSON.stringify(expand(JSON.parse(body)));
	} catch {
		// Not JSON: kept as it came.
	}
	captured.push({ method: req.method ?? 'GET', path: url.pathname, query: url.search, body });
	if (/^\/array\/[^/]+\/config$/.test(url.pathname)) return json(res, 200, remoteConfig);
	if (url.pathname.startsWith('/flags')) {
		return json(res, 200, { featureFlags: {}, featureFlagPayloads: {}, flags: {} });
	}
	// The server SDK's endpoint answers for each event of the batch by its uuid.
	if (url.pathname === '/i/v1/analytics/events') {
		const { batch = [] } = JSON.parse(body) as { batch?: { uuid: string }[] };
		return json(res, 200, {
			results: Object.fromEntries(batch.map((event) => [event.uuid, { result: 'ok' }]))
		});
	}
	json(res, 200, { status: 1 });
}

createServer((req, res) => {
	handle(req, res).catch((err: unknown) => {
		console.error(err);
		json(res, 500, { error: 'server_error' });
	});
}).listen(PORT, '127.0.0.1', () => {
	console.log(`fake PostHog at http://127.0.0.1:${PORT}`);
});
