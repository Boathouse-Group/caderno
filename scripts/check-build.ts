/**
 * Checks the build output that the image ships (`node scripts/check-build.ts [build]`, `build`
 * by default): no source map anywhere in it, no Sentry debug-ID snippet in the client's chunks,
 * no PostHog project key in any file, and the render worker in place. The one public image serves every install, and
 * without a DSN the browser loads none of Sentry's code ([decision 0087](../wiki/decisions/0087-error-reports-and-server-logs-in-sentry.md));
 * the PostHog key comes from the environment at start ([decision 0097](../wiki/decisions/0097-product-analytics-and-session-replay-in-posthog.md)).
 * Exits with code 1 and lists what it found.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** Every file below `dir`. */
function filesBelow(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const file = path.join(dir, entry.name);
		return entry.isDirectory() ? filesBelow(file) : [file];
	});
}

/** The SDK's own lazy chunk names itself, and reads the debug IDs that a page may carry. */
const SDK_CHUNK = 'sentry.javascript.';

/** The snippet Sentry's plugin and CLI inject at the top of a chunk, and nothing else holds. */
const SNIPPET = 'sentry-dbid-';

/**
 * A PostHog project key: keys come from the environment at start, never from the image. The
 * pattern accepts what `parsePostHogKey` (src/env.ts) accepts: `phc_`, then 1 to 200 letters,
 * digits, `_` or `-`.
 */
const POSTHOG_KEY = /phc_[A-Za-z0-9_-]{1,200}/;

/**
 * The render worker, which the server starts by this path relative to its own chunk
 * ([decision 0135](../wiki/decisions/0135-notes-render-in-a-worker-with-a-time-limit.md)), and
 * the name of its source file, which the build replaces in every server chunk.
 */
const RENDER_WORKER = path.join('server', 'render-worker.js');
const RENDER_WORKER_SOURCE = './render-worker.ts';

/** The problems in the build output of `build`; none when it is as it should be. */
export function checkBuild(build: string): string[] {
	const problems: string[] = [];
	if (!existsSync(path.join(build, RENDER_WORKER))) {
		problems.push(`${RENDER_WORKER}: the render worker is missing from the build output`);
	}
	for (const file of filesBelow(build)) {
		const name = path.relative(build, file);
		if (
			file.endsWith('.js') &&
			name.startsWith(`server${path.sep}`) &&
			readFileSync(file, 'utf8').includes(RENDER_WORKER_SOURCE)
		) {
			problems.push(`${name}: it starts the render worker from its source file`);
		}
		if (/\.map(?:\.br|\.gz)?$/.test(file)) {
			problems.push(`${name}: a source map is in the build output`);
			continue;
		}
		if (/\.(?:js|json|html|css|txt)$/.test(file) && POSTHOG_KEY.test(readFileSync(file, 'utf8'))) {
			problems.push(`${name}: it holds a PostHog project key`);
		}
		if (file.endsWith('.js') && name.startsWith(`client${path.sep}`)) {
			const code = readFileSync(file, 'utf8');
			if (code.includes(SNIPPET)) {
				problems.push(`${name}: it holds Sentry's debug-ID snippet`);
			} else if (code.includes('_sentryDebugIds') && !code.includes(SDK_CHUNK)) {
				problems.push(`${name}: it reads or sets debug IDs and is not the browser SDK's chunk`);
			}
		}
	}
	return problems;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
	const problems = checkBuild(path.resolve(process.argv[2] ?? 'build'));
	if (problems.length > 0) {
		console.error(problems.join('\n'));
		process.exit(1);
	}
	console.log(
		'The build output has no source map, no debug-ID snippet and no PostHog key, and has the render worker.'
	);
}
