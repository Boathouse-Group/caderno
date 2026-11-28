import { afterEach, describe, expect, it } from 'vitest';
import { setPlansConfigForTests, type PlansConfig } from '#lib/server/plans/config.ts';
import { fillContent, legalPage, legalPagesEnabled } from './legal';

const plans: PlansConfig = {
	defaultPlan: 'free',
	plans: {
		free: {
			notes: null,
			notesPerAcceptedInvite: 0,
			notesMax: null,
			assistants: null,
			historyDays: null,
			sharedFolders: null,
			warnAtNotes: [],
			checkout: false
		}
	}
};

describe('legalPagesEnabled', () => {
	afterEach(() => setPlansConfigForTests(undefined));

	it('is on for the hosted service, which has plans, and off for a self-hosted install', () => {
		setPlansConfigForTests(plans);
		expect(legalPagesEnabled()).toBe(true);
		setPlansConfigForTests(null);
		expect(legalPagesEnabled()).toBe(false);
	});
});

describe('fillContent', () => {
	it('keeps a block when any of its alternatives is set', () => {
		const page = '{{#if a|b}}\nShown\n{{/if}}';
		expect(fillContent(page, { b: true })).toBe('Shown');
		expect(fillContent(page, { a: 'x' })).toBe('Shown');
		expect(fillContent(page, {})).toBe('');
	});

	it('keeps a block whose value is set and drops one that is not', () => {
		const page = 'Before\n{{#if a}}\nWith a\n{{/if}}\n{{#if b}}\nWith b\n{{/if}}\nAfter';
		expect(fillContent(page, { a: true })).toBe('Before\nWith a\nAfter');
		expect(fillContent(page, { b: 'x' })).toBe('Before\nWith b\nAfter');
		expect(fillContent(page, { a: '', b: false })).toBe('Before\nAfter');
	});

	it('nests blocks and fills values in the lines that stay', () => {
		const page = '{{#if a}}\n## Title\n{{#if b}}\nTo {{b}}.\n{{/if}}\n{{/if}}';
		expect(fillContent(page, { a: true, b: 'me@example.test' })).toBe(
			'## Title\nTo me@example.test.'
		);
		expect(fillContent(page, { a: true })).toBe('## Title');
		expect(fillContent(page, { b: 'me@example.test' })).toBe('');
	});

	it('refuses blocks that do not match', () => {
		expect(() => fillContent('{{#if a}}\nx', {})).toThrow('without {{/if}}');
		expect(() => fillContent('x\n{{/if}}', {})).toThrow('without {{#if}}');
	});
});

describe('the connector documentation', () => {
	it.each(['en', 'pt-pt'])(
		'names the support address only when one is configured (%s)',
		(locale) => {
			const withAddress = legalPage('docs/connector', locale, { support: 'help@example.test' });
			expect(withAddress.html).toContain('help@example.test');
			const without = legalPage('docs/connector', locale, {});
			expect(without.html).not.toContain('help@example.test');
			expect(without.html).not.toMatch(/support@|caderno\.io|\{\{/);
			expect(without.html).not.toMatch(/<h2[^>]*>(Support|Suporte)</);
			expect(withAddress.html).toMatch(/<h2[^>]*>(Support|Suporte)</);
		}
	);

	it.each([
		['en', /privacy policy and the terms/],
		['pt-pt', /política de privacidade e os termos/]
	])('mentions the privacy policy and the terms only where they are served (%s)', (locale, see) => {
		for (const support of [undefined, 'help@example.test']) {
			expect(legalPage('docs/connector', locale, { support, legal: true }).html).toMatch(see);
			expect(legalPage('docs/connector', locale, { support, legal: false }).html).not.toMatch(see);
		}
		// With neither the address nor the texts, the section is gone.
		const bare = legalPage('docs/connector', locale, { legal: false }).html;
		expect(bare).not.toMatch(/<h2[^>]*>(Support|Suporte)</);
		// Where only the texts exist, the section says to see them.
		const hosted = legalPage('docs/connector', locale, { legal: true }).html;
		expect(hosted).toMatch(/<h2[^>]*>(Support|Suporte)</);
	});

	it('has no placeholder left in any language', () => {
		for (const locale of ['en', 'pt-pt']) {
			expect(legalPage('docs/connector', locale, { support: 'a@example.test' }).html).not.toContain(
				'{{'
			);
		}
	});
});
