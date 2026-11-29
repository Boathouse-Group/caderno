import { describe, expect, it } from 'vitest';
import { redirectResponse } from './redirect-response';

const redirect = { status: 303, location: '/suspended' };

function request(method: string, headers: Record<string, string> = {}): Request {
	return new Request('https://caderno.example/notes', { method, headers });
}

describe('redirectResponse', () => {
	it('is a plain redirect for a page request', () => {
		const response = redirectResponse({ isDataRequest: false, request: request('GET') }, redirect);
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/suspended');
		expect(response.body).toBeNull();
	});

	it('is a plain redirect for a form post without JavaScript', () => {
		const response = redirectResponse(
			{ isDataRequest: false, request: request('POST', { accept: 'text/html' }) },
			redirect
		);
		expect(response.status).toBe(303);
		expect(response.headers.get('location')).toBe('/suspended');
	});

	it('is the redirect as JSON for a data request', async () => {
		const response = redirectResponse({ isDataRequest: true, request: request('GET') }, redirect);
		expect(response.status).toBe(200);
		expect(response.headers.get('content-type')).toContain('application/json');
		expect(await response.json()).toEqual({
			type: 'redirect',
			status: 303,
			location: '/suspended'
		});
	});

	it('is the redirect as JSON for an enhanced form post', async () => {
		const response = redirectResponse(
			{
				isDataRequest: false,
				request: request('POST', { accept: 'application/json', 'x-sveltekit-action': 'true' })
			},
			redirect
		);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({
			type: 'redirect',
			status: 303,
			location: '/suspended'
		});
	});
});
