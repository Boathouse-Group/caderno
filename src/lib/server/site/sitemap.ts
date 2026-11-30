import { PUBLIC_ROUTES } from '#lib/components/site/public-routes.ts';
import { GUIDE_CLIENTS } from '#lib/onboarding/clients.ts';
import { TEMPLATES } from '#lib/server/onboarding/templates.ts';

/** The pages behind each public route with a parameter. */
const EXPANSIONS: Record<string, readonly string[]> = {
	'/ligar/[client]': GUIDE_CLIENTS,
	'/modelos/[name]': TEMPLATES
};

/** Public routes that are not pages to index: an invitation is one person's link. */
export const NOT_IN_SITEMAP: ReadonlySet<string> = new Set(['/convite/[code]']);

/**
 * Pages that answer only on the hosted service: the privacy policy and the terms (decision
 * 0083) and the comparison (decision 0122).
 */
export const HOSTED_ONLY: ReadonlySet<string> = new Set(['/comparar', '/privacidade', '/termos']);

/**
 * The addresses of the public site on this install, from `PUBLIC_ROUTES`, so a new public page
 * joins the sitemap by itself. A page answers in the reader's language at one address, so each
 * is listed once.
 */
export function sitemapPaths(hosted: boolean): string[] {
	const paths: string[] = [];
	for (const route of [...PUBLIC_ROUTES].sort()) {
		if (NOT_IN_SITEMAP.has(route) || (!hosted && HOSTED_ONLY.has(route))) continue;
		if (!route.includes('[')) {
			paths.push(route);
			continue;
		}
		const values = EXPANSIONS[route];
		if (!values) throw new Error(`sitemap: no pages listed for the public route ${route}`);
		const [before, after] = route.split(/\[[^\]]+\]/);
		for (const value of values) paths.push(`${before}${value}${after}`);
	}
	return paths;
}

function escapeXml(text: string): string {
	return text
		.replaceAll('&', '&amp;')
		.replaceAll('<', '&lt;')
		.replaceAll('>', '&gt;')
		.replaceAll('"', '&quot;')
		.replaceAll("'", '&apos;');
}

/** The sitemap document, with absolute addresses on `origin`. */
export function sitemapXml(origin: string, hosted: boolean): string {
	const base = new URL(origin).origin;
	const urls = sitemapPaths(hosted)
		.map((path) => `\t<url><loc>${escapeXml(`${base}${path}`)}</loc></url>`)
		.join('\n');
	return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

/** robots.txt: every crawler may read everything, and the sitemap's address. */
export function robotsTxt(origin: string): string {
	const base = new URL(origin).origin;
	return [
		'# allow crawling everything by default',
		'User-agent: *',
		'Disallow:',
		'',
		`Sitemap: ${base}/sitemap.xml`,
		''
	].join('\n');
}
