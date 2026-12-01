import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
	BRAND_COLOURS,
	HOME_LONG_LINE,
	HOME_SHORT_LINE,
	HOME_STEPS_LINE,
	HOME_STEPS_ROW,
	HOME_STEPS_WINDOWS,
	HOME_WRITER_MARKS,
	LOGO_LINE,
	MARK,
	MARK_CROP,
	MARK_LINE_VIEWBOX,
	type LineDrawing
} from './brand.ts';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');

/** The last point of a hand's path. */
function handEnd(hand: string | undefined) {
	const end = /(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)$/.exec(hand ?? '')!;
	return { x: Number(end[1]), y: Number(end[2]) };
}

/** A steps path (`M x y H x V y …`) as its start and its level runs, each from x to x at y. */
function stepsOf(drawing: LineDrawing) {
	const move = /^M(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)/.exec(drawing.steps ?? '')!;
	const start = { x: Number(move[1]), y: Number(move[2]) };
	const segments: { from: number; to: number; y: number }[] = [];
	let x = start.x;
	let y = start.y;
	for (const [, command, value] of (drawing.steps ?? '').matchAll(/([HV])(\d+(?:\.\d+)?)/g)) {
		if (command === 'H') {
			segments.push({ from: x, to: Number(value), y });
			x = Number(value);
		} else {
			y = Number(value);
		}
	}
	return { start, segments };
}

describe('the Passagem mark', () => {
	it('draws the full mark in its SVG source', () => {
		const svg = read('./assets/brand/passagem.svg');
		expect(svg).toContain(`viewBox="${MARK.viewBox}"`);
		expect(svg).toContain(`d="${MARK.hand}"`);
		expect(svg).toContain(`d="${MARK.steps}"`);
		expect(svg).toContain(`stroke-width="${MARK.strokeWidth}"`);
	});

	it("draws the README's header in the logo's crop, navy on white and white on ink", () => {
		const colours = {
			'./assets/brand/passagem-readme.svg': BRAND_COLOURS.navy,
			'./assets/brand/passagem-readme-dark.svg': BRAND_COLOURS.white
		};
		for (const [file, hand] of Object.entries(colours)) {
			const svg = read(file);
			expect(svg, file).toContain(`viewBox="${MARK_LINE_VIEWBOX}"`);
			expect(svg, file).toContain(`d="${MARK.hand}" fill="none" stroke="${hand}"`);
			expect(svg, file).toContain(`d="${MARK.steps}" fill="none" stroke="${BRAND_COLOURS.sky}"`);
			expect(svg, file).toContain(`stroke-width="${MARK.strokeWidth}"`);
		}
	});

	it("keeps the line's crop inside the box and around the drawing from its first to its last point", () => {
		const [x, y, width, height] = MARK_LINE_VIEWBOX.split(' ').map(Number);
		expect(x).toBeGreaterThanOrEqual(0);
		expect(y).toBeGreaterThanOrEqual(0);
		expect(x + width).toBeLessThanOrEqual(100);
		expect(y + height).toBeLessThanOrEqual(100);
		const half = MARK.strokeWidth / 2;
		const first = Number(/^M(\d+)/.exec(MARK.hand)![1]);
		const last = Number(/(\d+)$/.exec(MARK.steps)![1]);
		expect(x).toBeLessThanOrEqual(first - half);
		expect(x + width).toBeGreaterThanOrEqual(last + half);
	});

	it('crops the same drawing for the small sizes: its source, the favicon and the app icon', () => {
		expect(MARK_CROP.hand).toBe(MARK.hand);
		expect(MARK_CROP.steps).toBe(MARK.steps);
		for (const file of [
			'./assets/brand/passagem-crop.svg',
			'./assets/icons/favicon.svg',
			'./assets/icons/icon.svg'
		]) {
			const svg = read(file);
			expect(svg, file).toContain(`viewBox="${MARK_CROP.viewBox}"`);
			expect(svg, file).toContain(`d="${MARK_CROP.hand}"`);
			expect(svg, file).toContain(`d="${MARK_CROP.steps}"`);
			expect(svg, file).toContain(`stroke-width="${MARK_CROP.strokeWidth}"`);
		}
	});

	it('draws the logo line as one line: the hand, then steps of one width rising to the right', () => {
		const end = /(\d+(?:\.\d+)?) (\d+(?:\.\d+)?)$/.exec(LOGO_LINE.hand);
		expect(LOGO_LINE.steps.startsWith(`M${end?.[1]} ${end?.[2]}`)).toBe(true);
		const across = [...LOGO_LINE.steps.matchAll(/H(\d+)/g)].map((match) => Number(match[1]));
		const heights = [...LOGO_LINE.steps.matchAll(/V(\d+)/g)].map((match) => Number(match[1]));
		const start = Number(end?.[1]);
		// Every step but the last, which runs to the edge, is as wide as the first.
		const widths = across.slice(0, -1).map((x, i) => x - (i === 0 ? start : across[i - 1]));
		expect(new Set(widths).size).toBe(1);
		expect(heights.length).toBeGreaterThan(4);
		expect(heights.at(-1)!).toBeLessThan(Number(end?.[2]));
	});

	it("draws the short line of the hero's demo as the mock-up: steps alternating between two heights", () => {
		expect(HOME_SHORT_LINE).toEqual({
			hand: 'M8 6 C 8 22, 34 30, 44 20 C 52 12, 40 6, 36 16 C 32 28, 60 30, 80 30',
			steps: 'M80 30 H104 V18 H128 V30 H152 V18 H182',
			viewBox: '0 0 190 40'
		});
		const { start, segments } = stepsOf(HOME_SHORT_LINE);
		expect(start).toEqual(handEnd(HOME_SHORT_LINE.hand));
		// Every step but the last, which runs on, is as wide as the first.
		const widths = segments.slice(0, -1).map((s) => s.to - s.from);
		expect(new Set(widths).size).toBe(1);
		// Two heights, the hand's level and one above it, taking turns.
		const heights = segments.map((s) => s.y);
		expect(new Set(heights).size).toBe(2);
		heights.forEach((y, i) => expect(y).toBe(i % 2 === 0 ? start.y : heights[1]));
	});

	it('draws the long line of the dark band like the logo line: steps of one width rising to the right', () => {
		const [, , width] = HOME_LONG_LINE.viewBox.split(' ').map(Number);
		// A wave, the downward loop, the way to the mark's closed loop, that loop and a tail.
		expect(HOME_LONG_LINE.hand.match(/C /g)?.length).toBe(8);
		const { start, segments } = stepsOf(HOME_LONG_LINE);
		expect(start).toEqual(handEnd(HOME_LONG_LINE.hand));
		expect(new Set(segments.map((s) => s.to - s.from)).size).toBe(1);
		expect(segments.at(-1)!.to).toBeLessThanOrEqual(width);
		// Irregular heights, never two alternating ones, ending above where they start.
		const heights = segments.slice(1).map((s) => s.y);
		expect(new Set(heights).size).toBeGreaterThan(3);
		expect(Math.min(...heights)).toBe(heights.at(-1));
		expect(heights.at(-1)!).toBeLessThan(start.y);
	});

	it('draws the three steps as one line: the hand to 2, steps through 3 at its level, then rising', () => {
		expect(HOME_STEPS_LINE.viewBox).toBe('0 0 1120 60');
		expect(HOME_STEPS_ROW).toEqual({ width: 1120, height: 60, circle: 52, circles: [0, 373, 746] });
		const level = HOME_STEPS_ROW.height / 2;
		const centres = HOME_STEPS_ROW.circles.map((x) => x + HOME_STEPS_ROW.circle / 2);
		// The hand starts at the centre of circle 1, passes the centre of circle 2 and loops between.
		expect(HOME_STEPS_LINE.hand.startsWith(`M${centres[0]} ${level} `)).toBe(true);
		expect(HOME_STEPS_LINE.hand).toContain(` ${centres[1]} ${level} C`);
		const { start, segments } = stepsOf(HOME_STEPS_LINE);
		expect(start).toEqual(handEnd(HOME_STEPS_LINE.hand));
		// The hand turns into steps right after 2, well before 3.
		expect(start.x).toBeGreaterThan(centres[1]);
		expect(start.x).toBeLessThan(HOME_STEPS_ROW.circles[2]);
		// Steps on a 40-unit grid; the last one runs to the end of the row.
		for (const s of segments.slice(0, -1)) expect((s.to - s.from) % 40).toBe(0);
		expect(segments.at(-1)!.to).toBeLessThanOrEqual(HOME_STEPS_ROW.width);
		// Circle 3 sits on one step at the level of its centre, entered and left low.
		const third = HOME_STEPS_ROW.circles[2];
		const under = segments.findIndex(
			(s) => s.from <= third && s.to >= third + HOME_STEPS_ROW.circle
		);
		expect(under).toBeGreaterThan(0);
		expect(segments[under].y).toBe(level);
		// Only then do they rise, irregularly, ending at their highest.
		const after = segments.slice(under + 1).map((s) => s.y);
		expect(after.every((y) => y < level)).toBe(true);
		expect(new Set(after).size).toBeGreaterThan(3);
		expect(Math.min(...after)).toBe(after.at(-1));
	});

	it('shows the same steps line on a phone as three windows, from each circle to the next', () => {
		const centres = HOME_STEPS_ROW.circles.map((x) => x + HOME_STEPS_ROW.circle / 2);
		expect(HOME_STEPS_WINDOWS).toHaveLength(3);
		HOME_STEPS_WINDOWS.forEach((window, i) => {
			expect(window.hand).toBe(HOME_STEPS_LINE.hand);
			expect(window.steps).toBe(HOME_STEPS_LINE.steps);
			const [x, y, w, h] = window.viewBox.split(' ').map(Number);
			expect([x, y, h]).toEqual([centres[i], 0, HOME_STEPS_ROW.height]);
			expect(x + w).toBe(i < 2 ? centres[i + 1] : HOME_STEPS_ROW.width - 2);
		});
	});

	it('marks who wrote a version with the hand or the steps of the mark itself', () => {
		expect(HOME_WRITER_MARKS.person.hand).toBe(MARK.hand);
		expect(HOME_WRITER_MARKS.assistant.steps).toBe(MARK.steps);
	});

	it('uses the brand colours of the theme', () => {
		const theme = read('../routes/theme.css').toLowerCase();
		expect(theme).toContain(`--color-navy: ${BRAND_COLOURS.navy.toLowerCase()};`);
		expect(theme).toContain(`--color-sky: ${BRAND_COLOURS.sky.toLowerCase()};`);
		expect(theme).toContain(`--color-sun: ${BRAND_COLOURS.sun.toLowerCase()};`);
		expect(theme).toContain(`--color-ink: ${BRAND_COLOURS.ink.toLowerCase()};`);
	});
});
