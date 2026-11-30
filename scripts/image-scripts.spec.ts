import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The image runs some scripts as they are (`node scripts/start.ts`, the operator's
 * `scripts/delete-account.ts`), copied one by one into its runtime stage. Every module they
 * import must be in the image too: a relative import must be copied as well, and a package
 * must be a production dependency, which `pnpm prune --prod` keeps.
 */
const root = path.resolve(import.meta.dirname, '..');

/** The scripts the Dockerfile's runtime stage copies, as paths relative to the repository. */
function copiedScripts(): string[] {
	const dockerfile = readFileSync(path.join(root, 'Dockerfile'), 'utf8').replace(/\\\n/g, ' ');
	const runtime = dockerfile.slice(dockerfile.lastIndexOf('\nFROM '));
	const copied: string[] = [];
	for (const line of runtime.split('\n')) {
		if (!/^COPY\s/.test(line)) continue;
		for (const source of line.matchAll(/\/app\/(scripts\/\S+\.ts)\b/g)) copied.push(source[1]);
	}
	return copied;
}

/** The modules a file imports, statically or dynamically, as written. */
function importsOf(file: string): string[] {
	const code = readFileSync(path.join(root, file), 'utf8');
	const patterns = [
		/^\s*(?:import|export)\b[^;'"]*?\bfrom\s*['"]([^'"]+)['"]/gm,
		/^\s*import\s*['"]([^'"]+)['"]/gm,
		/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g
	];
	return patterns.flatMap((p) => [...code.matchAll(p)].map((m) => m[1]));
}

describe('the scripts the image copies', () => {
	it('copies the operator and start scripts', () => {
		expect(copiedScripts()).toEqual(
			expect.arrayContaining(['scripts/start.ts', 'scripts/delete-account.ts'])
		);
	});

	it('copies every module they import, and their packages are production dependencies', () => {
		const copied = new Set(copiedScripts());
		const pkg = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')) as {
			dependencies: Record<string, string>;
		};
		const problems: string[] = [];
		for (const file of copied) {
			for (const spec of importsOf(file)) {
				if (spec.startsWith('node:')) continue;
				if (spec.startsWith('.')) {
					const target = path.posix.normalize(path.posix.join(path.posix.dirname(file), spec));
					if (!copied.has(target)) problems.push(`${file} imports ${target}, which is not copied`);
					continue;
				}
				const name = spec.startsWith('@')
					? spec.split('/').slice(0, 2).join('/')
					: spec.split('/')[0];
				if (!pkg.dependencies[name]) {
					problems.push(`${file} imports ${name}, which is not a production dependency`);
				}
			}
		}
		expect(problems).toEqual([]);
	});
});
