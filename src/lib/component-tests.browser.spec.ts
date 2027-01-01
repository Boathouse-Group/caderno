import { expect, it } from 'vitest';

// The second names a file in a way SvelteKit's handler does not read as one.
it.each(['/notes-stamp', '/src%2Fapp.html'])(
	'a request for %s does not start the app',
	async (url) => {
		const response = await fetch(url);
		expect(response.status).toBe(503);
		expect(await response.text()).toBe('The app does not run in the component tests.');
	}
);
