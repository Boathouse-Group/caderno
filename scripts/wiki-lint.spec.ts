import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { lintWiki } from './wiki-lint.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const created: string[] = [];

function fixture(files: Record<string, string>): string {
	const dir = mkdtempSync(path.join(tmpdir(), 'wiki-lint-'));
	created.push(dir);
	for (const [name, content] of Object.entries(files)) {
		const full = path.join(dir, name);
		mkdirSync(path.dirname(full), { recursive: true });
		writeFileSync(full, content);
	}
	return dir;
}

afterEach(() => {
	for (const dir of created.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe('wiki lint', () => {
	it('finds no problems in the real wiki', () => {
		expect(lintWiki(repoRoot)).toEqual([]);
	});

	it('reports a broken link', () => {
		const dir = fixture({
			'wiki/index.md': '# Index\n\n- [A](a.md)\n',
			'wiki/log.md': '# Log\n\n## [2026-11-26] setup | Created\n',
			'wiki/a.md': '# A\n\nSee [missing](missing.md).\n'
		});
		const problems = lintWiki(dir);
		expect(problems.some((p) => p.includes('wiki/a.md') && p.includes('missing.md'))).toBe(true);
	});

	it('reports a page that is missing from the index', () => {
		const dir = fixture({
			'wiki/index.md': '# Index\n\n- [A](a.md)\n',
			'wiki/log.md': '# Log\n\n## [2026-11-26] setup | Created\n',
			'wiki/a.md': '# A\n\nSee [B](b.md).\n',
			'wiki/b.md': '# B\n'
		});
		const problems = lintWiki(dir);
		expect(problems).toContain('wiki/b.md: not listed in wiki/index.md');
	});
});
