import { isHttpError, isRedirect } from '@sveltejs/kit';
import { describe, expect, it } from 'vitest';
import { load } from './+page.server';

/** What the guide page answers for a client in the address, when it throws. */
async function answer(client: string, search = '') {
	const event = {
		params: { client },
		locals: {},
		url: new URL(`http://localhost/ligar/${client}${search}`)
	} as unknown as Parameters<typeof load>[0];
	try {
		await load(event);
	} catch (thrown) {
		if (isRedirect(thrown)) return { status: thrown.status, location: thrown.location };
		if (isHttpError(thrown)) return { status: thrown.status, location: null };
		throw thrown;
	}
	throw new Error('no redirect and no error');
}

describe('the old guide addresses', () => {
	it('redirect permanently to the guides that replaced them, with their query', async () => {
		expect(await answer('le-chat')).toEqual({ status: 308, location: '/ligar/mistral-vibe' });
		expect(await answer('vscode')).toEqual({ status: 308, location: '/ligar/github-copilot' });
		expect(await answer('vscode', '?ref=footer')).toEqual({
			status: 308,
			location: '/ligar/github-copilot?ref=footer'
		});
	});

	it('leave an unknown address as not found', async () => {
		expect(await answer('unknown')).toEqual({ status: 404, location: null });
	});
});
