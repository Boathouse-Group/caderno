/**
 * Checks the build output that the image ships (`node scripts/check-build.ts [build]`, `build`
 * by default): no source map anywhere in it, and no Sentry debug-ID snippet in the client's
 * chunks. The one public image serves every install, and without a DSN the browser loads none
 * of Sentry's code ([decision 0087](../wiki/decisions/0087-error-reports-and-server-logs-in-sentry.md)).
 * Exits with code 1 and lists what it found.
 */
import { readdirSync, readFileSync } from 'node:fs';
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

/** The problems in the build output of `build`; none when it is as it should be. */
export function checkBuild(build: string): string[] {
	const problems: string[] = [];
	for (const file of filesBelow(build)) {
		const name = path.relative(build, file);
		if (/\.map(?:\.br|\.gz)?$/.test(file)) {
			problems.push(`${name}: a source map is in the build output`);
		} else if (file.endsWith('.js') && name.startsWith(`client${path.sep}`)) {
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
	console.log('The build output has no source map and no debug-ID snippet.');
}
