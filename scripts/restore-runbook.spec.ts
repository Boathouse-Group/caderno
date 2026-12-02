import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { RUNBOOK } from '../tests/selfhost/runbook.ts';

const page = readFileSync(
	path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../wiki/operations/restore.md'),
	'utf8'
);

describe('the restore page', () => {
	for (const [step, commands] of Object.entries(RUNBOOK)) {
		for (const command of [commands].flat()) {
			it(`holds the command the selfhost test runs for "${step}"`, () => {
				expect(page).toContain(command);
			});
		}
	}
});
