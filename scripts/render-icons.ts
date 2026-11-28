// Renders the raster icons from the brand paths in src/lib/brand.ts, in Chromium: the PNGs and
// favicon.ico in src/lib/assets/icons/ (served by the icon routes) and the email logo in static/.
// Run with `node scripts/render-icons.ts` after the mark changes, and commit the results.
// Only erasable TypeScript syntax, so Node's type stripping can run it.
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { BRAND_COLOURS, MARK, MARK_CROP, type Mark } from '../src/lib/brand.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Where the files go, relative to the repository. */
const ICONS_DIR = 'src/lib/assets/icons';
const STATIC_DIR = 'static';

interface Icon {
	dir: string;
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

/** The sizes inside favicon.ico. */
const ICO_SIZES = [16, 32, 48];

function favicon(size: number, file: string): Icon {
	return {
		dir: ICONS_DIR,
		file,
		width: size,
		height: size,
		mark: MARK_CROP,
		background: false
	};
}

const ICONS: Icon[] = [
	// Google's favicon rule: a size that is a multiple of 48 px.
	favicon(48, 'favicon-48.png'),
	// iOS rounds the corners itself.
	{
		dir: ICONS_DIR,
		file: 'apple-touch-icon.png',
		width: 180,
		height: 180,
		mark: MARK_CROP,
		background: true
	},
	{
		dir: ICONS_DIR,
		file: 'icon-192.png',
		width: 192,
		height: 192,
		mark: MARK_CROP,
		background: true,
		radius: 0.22
	},
	{
		dir: ICONS_DIR,
		file: 'icon-512.png',
		width: 512,
		height: 512,
		mark: MARK_CROP,
		background: true,
		radius: 0.22
	},
	// Drawn at 56 × 28 in emails, three times as dense for sharp screens.
	{
		dir: STATIC_DIR,
		file: 'email-logo.png',
		width: 168,
		height: 84,
		mark: MARK,
		viewBox: LINE,
		background: true
	}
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

/** An ICO file that holds one PNG per size (supported by every browser and by Google). */
function ico(images: { size: number; png: Buffer }[]): Buffer {
	const header = Buffer.alloc(6 + 16 * images.length);
	header.writeUInt16LE(1, 2); // type: icon
	header.writeUInt16LE(images.length, 4);
	let offset = header.length;
	images.forEach(({ size, png }, i) => {
		const entry = 6 + 16 * i;
		header.writeUInt8(size, entry); // width
		header.writeUInt8(size, entry + 1); // height
		header.writeUInt16LE(1, entry + 4); // colour planes
		header.writeUInt16LE(32, entry + 6); // bits per pixel
		header.writeUInt32LE(png.length, entry + 8);
		header.writeUInt32LE(offset, entry + 12);
		offset += png.length;
	});
	return Buffer.concat([header, ...images.map((image) => image.png)]);
}

const browser = await chromium.launch();
try {
	const page = await browser.newPage({ deviceScaleFactor: 1 });
	const render = async (icon: Icon): Promise<Buffer> => {
		await page.setContent(
			`<body style="margin:0;background:transparent"><div id="icon" style="display:inline-flex">${svg(icon)}</div></body>`
		);
		return page.locator('#icon').screenshot({ omitBackground: true });
	};
	for (const icon of ICONS) {
		writeFileSync(path.join(root, icon.dir, icon.file), await render(icon));
		console.log(`${icon.dir}/${icon.file}`);
	}
	const images = [];
	for (const size of ICO_SIZES) {
		images.push({ size, png: await render(favicon(size, `favicon-${size}.png`)) });
	}
	writeFileSync(path.join(root, ICONS_DIR, 'favicon.ico'), ico(images));
	console.log(`${ICONS_DIR}/favicon.ico`);
} finally {
	await browser.close();
}
