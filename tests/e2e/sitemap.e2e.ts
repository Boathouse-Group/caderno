import { expect, test } from './helpers/test';

test('the sitemap lists public pages that answer, and robots.txt points at it', async ({
	request,
	baseURL
}) => {
	const sitemap = await request.get('/sitemap.xml');
	expect(sitemap.status()).toBe(200);
	expect(sitemap.headers()['content-type']).toContain('application/xml');
	const locs = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
	expect(locs.length).toBeGreaterThan(15);
	const origin = new URL(locs[0]).origin;
	for (const loc of locs) {
		const url = new URL(loc);
		expect(url.origin).toBe(origin);
		expect(url.pathname).not.toMatch(/^\/(convite|notes|settings)/);
		// Every page listed answers on this install, signed out (the legal pages here: plans).
		const page = await request.get(url.pathname, { maxRedirects: 0 });
		expect(page.status(), url.pathname).toBe(200);
	}
	expect(locs.map((loc) => new URL(loc).pathname)).toEqual(
		expect.arrayContaining(['/', '/ligar/claude', '/modelos/llm-wiki', '/privacidade', '/termos'])
	);

	const robots = await request.get('/robots.txt');
	expect(robots.status()).toBe(200);
	expect(robots.headers()['content-type']).toContain('text/plain');
	// Everything allowed, as before, and the sitemap's address on the origin.
	expect(await robots.text()).toBe(
		`# allow crawling everything by default\nUser-agent: *\nDisallow:\n\nSitemap: ${origin}/sitemap.xml\n`
	);
	expect(new URL(baseURL!).origin).toBe(origin);
});
