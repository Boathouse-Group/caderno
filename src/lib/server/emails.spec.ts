import { describe, expect, it } from 'vitest';
import { ORIGIN } from '$app/env/private';
import { PUBLIC_APP_NAME } from '$app/env/public';
import { layout } from './emails';

describe('email layout', () => {
	const html = layout('Title', ['Body'], { label: 'Open', url: 'https://example.test/open' });

	it('shows the logo as a PNG from the app, with alt text and a fixed size, then the name', () => {
		const logo = new URL('/email-logo.png', ORIGIN).href;
		expect(html).toContain(`<img src="${logo}" width="56" height="28" alt="`);
		expect(html).not.toContain('alt=""');
		expect(html).toContain(`>${PUBLIC_APP_NAME}</td>`);
		expect(html).not.toContain('<svg');
	});

	it('uses the brand colours: sky button with ink text, ink text', () => {
		expect(html).toContain('background:#89CDFC;color:#1A1D24');
		expect(html).not.toContain('background:#123E86');
		expect(html).toContain('color:#1A1D24');
		expect(html).not.toMatch(/#CA4A25|#1F7A7A|#14213D|#FFFDFA/i);
	});
});
