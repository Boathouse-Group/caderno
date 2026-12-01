import { describe, expect, it } from 'vitest';
import { PUBLIC_ROUTES } from '#lib/components/site/public-routes.ts';
import { GUIDE_CLIENTS, RENAMED_GUIDES } from '#lib/onboarding/clients.ts';
import { TEMPLATES } from '#lib/server/onboarding/templates.ts';
import { HOSTED_ONLY, NOT_IN_SITEMAP, robotsTxt, sitemapPaths, sitemapXml } from './sitemap';

/** The route id a sitemap path came from. */
function routeOf(path: string): string {
	if (path.startsWith('/ligar/')) return '/ligar/[client]';
	if (path.startsWith('/modelos/')) return '/modelos/[name]';
	return path;
}

describe('the sitemap', () => {
	it('lists every public route but the invitation, so a new public page is not forgotten', () => {
		const listed = new Set(sitemapPaths(true).map(routeOf));
		const expected = [...PUBLIC_ROUTES].filter((route) => !NOT_IN_SITEMAP.has(route));
		expect([...listed].sort()).toEqual(expected.sort());
		expect(sitemapPaths(true).some((path) => path.startsWith('/convite'))).toBe(false);
	});

	it('expands the guides and the templates', () => {
		const paths = sitemapPaths(true);
		for (const client of GUIDE_CLIENTS) expect(paths).toContain(`/ligar/${client}`);
		for (const name of TEMPLATES) expect(paths).toContain(`/modelos/${name}`);
		// An old guide address only redirects, so it is not a page to index.
		for (const old of Object.keys(RENAMED_GUIDES)) expect(paths).not.toContain(`/ligar/${old}`);
	});

	it('leaves out the legal pages and the comparison on a self-hosted install', () => {
		expect([...HOSTED_ONLY].sort()).toEqual(['/comparar', '/privacidade', '/termos']);
		const selfHosted = sitemapPaths(false);
		for (const route of HOSTED_ONLY) {
			expect(sitemapPaths(true)).toContain(route);
			expect(selfHosted).not.toContain(route);
		}
	});

	it('writes absolute addresses on the origin, escaped', () => {
		const xml = sitemapXml('https://notes.example.com/', true);
		expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns=/);
		expect(xml).toContain('<loc>https://notes.example.com/</loc>');
		expect(xml).toContain('<loc>https://notes.example.com/ligar/claude</loc>');
		expect(xml).toContain('<loc>https://notes.example.com/precos</loc>');
		expect(xml.match(/<url>/g)).toHaveLength(sitemapPaths(true).length);
	});
});

describe('robots.txt', () => {
	it('allows everything and names the sitemap on the origin', () => {
		expect(robotsTxt('https://notes.example.com/')).toBe(
			'# allow crawling everything by default\nUser-agent: *\nDisallow:\n\nSitemap: https://notes.example.com/sitemap.xml\n'
		);
	});
});
