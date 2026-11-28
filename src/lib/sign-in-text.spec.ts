import { beforeEach, describe, expect, it } from 'vitest';
import { overwriteGetLocale } from '#lib/paraglide/runtime.js';
import { providerRefusalText, signupHintText } from './sign-in-text.ts';

const APP = 'Caderno';

beforeEach(() => overwriteGetLocale(() => 'en'));

describe('what sign-in says to someone with no account', () => {
	it('keeps the self-hosted wording for a provider refusal on an install by invitation', () => {
		expect(providerRefusalText('by-invitation', APP)).toBe(
			'Accounts on this notebook are by invitation, and there is none for that email. Ask its admin, or the person who wants to share a folder with you.'
		);
		expect(providerRefusalText(null, APP)).toBe(providerRefusalText('by-invitation', APP));
	});

	it('says that the hosted service opens soon', () => {
		expect(providerRefusalText('opening-soon', APP)).toBe(
			'Caderno opens soon, and there is no account for that email yet. For now, only people who were invited by someone already using Caderno can sign in.'
		);
	});

	it('picks the hint under the buttons by the same notice', () => {
		expect(signupHintText('by-invitation', APP)).toBe(
			'Accounts on this notebook are by invitation. If you have none, ask its admin.'
		);
		expect(signupHintText('opening-soon', APP)).toMatch(/^Caderno opens soon\./);
		expect(signupHintText(null, APP)).toBeNull();
	});

	it('does the same in Portuguese', () => {
		overwriteGetLocale(() => 'pt-pt');
		expect(providerRefusalText('by-invitation', APP)).toMatch(
			/^Neste caderno, as contas são por convite/
		);
		expect(providerRefusalText('opening-soon', APP)).toMatch(/^O Caderno abre brevemente/);
		expect(signupHintText('by-invitation', APP)).toMatch(
			/^Neste caderno, as contas são por convite/
		);
		expect(signupHintText(null, APP)).toBeNull();
	});
});
