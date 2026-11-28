import { describe, expect, it } from 'vitest';
import en from '../../messages/en.json' with { type: 'json' };
import ptPt from '../../messages/pt-pt.json' with { type: 'json' };

/**
 * Paraglide copies each message into a JSDoc comment; an "@" before a placeholder or at the
 * end of a sentence turns into a broken JSDoc tag and fails the type check in a clean build.
 */
describe('message files', () => {
	for (const [locale, messages] of Object.entries({ en, 'pt-pt': ptPt })) {
		it(`${locale}: no "@" right before a placeholder or a full stop`, () => {
			const broken = Object.entries(messages as Record<string, unknown>)
				.filter(([, value]) => typeof value === 'string' && /@(\{|\.)/.test(value))
				.map(([key]) => key);
			expect(broken).toEqual([]);
		});
	}

	it('both languages have the same keys', () => {
		expect(Object.keys(ptPt).sort()).toEqual(Object.keys(en).sort());
	});
});
