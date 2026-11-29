import { describe, expect, it, vi } from 'vitest';
import { demoNotes } from './demo';

vi.mock('$app/env/public', () => ({ PUBLIC_APP_NAME: "Ana's $& $1 $$ notes" }));

describe('the brand in the Demo folder', () => {
	it('is written as it is, whatever characters the name holds', () => {
		for (const locale of ['en', 'pt-pt']) {
			const text = demoNotes(locale)
				.map((n) => n.content)
				.join('\n');
			expect(text).toContain("Ana's $& $1 $$ notes");
			expect(text).not.toContain('{{app}}');
		}
	});
});
