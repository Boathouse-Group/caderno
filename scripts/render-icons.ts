// Renders the raster icons in static/ from the brand paths in src/lib/brand.ts, in Chromium.
// Run with `node scripts/render-icons.ts` after the mark changes, and commit the PNGs.
// Only erasable TypeScript syntax, so Node's type stripping can run it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BRAND_COLOURS, MARK, MARK_CROP, type Mark } from '../src/lib/brand.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

interface Icon {
	file: string;
	width: number;
	height: number;
	mark: Mark;
	/** The part of the 100 × 100 box to show; the mark's own view box when left out. */
	viewBox?: string;
	/** A white background, or none (transparent). */
	background: boolean;
	/** Corner radius of the background, as a share of its width. */
	radius?: number;
}

/** The full mark's drawing, with room for the round caps. */
const LINE = '4 28 92 46';

const ICONS: Icon[] = [
	{ file: 'favicon-32.png', width: 32, height: 32, mark: MARK_CROP, background: false },
	// iOS rounds the corners itself.
	{ file: 'apple-touch-icon.png', width: 180, height: 180, mark: MARK_CROP, background: true },
	{
		file: 'icon-192.png',
		width: 192,
		height: 192,
		mark: MARK_CROP,
		background: true,
		radius: 0.22
	},
	{
		file: 'icon-512.png',
		width: 512,
		height: 512,
		mark: MARK_CROP,
		background: true,
		radius: 0.22
	},
	// Drawn at 56 × 28 in emails, three times as dense for sharp screens.
	{ file: 'email-logo.png', width: 168, height: 84, mark: MARK, viewBox: LINE, background: true }
];

function svg(icon: Icon): string {
	const { mark } = icon;
	const viewBox = icon.viewBox ?? mark.viewBox;
	const [x, y, w, h] = viewBox.split(' ').map(Number);
	const back = icon.background
		? `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${(icon.radius ?? 0) * w}" fill="${BRAND_COLOURS.white}"/>`
		: '';
	const body =
		`<g fill="none" stroke-width="${mark.strokeWidth}" stroke-linecap="round" stroke-linejoin="round">` +
		`<path d="${mark.hand}" stroke="${BRAND_COLOURS.navy}"/><path d="${mark.steps}" stroke="${BRAND_COLOURS.sky}"/></g>`;
	return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${viewBox}" width="${icon.width}" height="${icon.height}">${back}${body}</svg>`;
}

const browser = await chromium.launch();
try {
	const page = await browser.newPage({ deviceScaleFactor: 1 });
	for (const icon of ICONS) {
		await page.setContent(
			`<body style="margin:0;background:transparent"><div id="icon" style="display:inline-flex">${svg(icon)}</div></body>`
		);
		await page
			.locator('#icon')
			.screenshot({ path: path.join(root, 'static', icon.file), omitBackground: true });
		console.log(`static/${icon.file}`);
	}
} finally {
	await browser.close();
}
