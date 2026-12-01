/**
 * The "Passagem" mark: one line that starts handwritten, with a loop, and goes on as machine
 * steps. The person passes the pen to the assistant, in the same notes. The drawing sits in a
 * 100 × 100 box, stroked with round caps and joins. The SVG files in `src/lib/assets/brand/`,
 * the favicon and the icons in `static/` carry the same paths (checked by brand.spec.ts).
 */
export interface Mark {
	/** The handwritten part: navy on white, white on ink, ink on sky. */
	hand: string;
	/** The machine steps: sky on white and on ink, ink on sky. */
	steps: string;
	strokeWidth: number;
	/** The part of the 100 × 100 box that is shown. */
	viewBox: string;
}

/** From 64 px up, and the header, the footers and the emails at any size. */
export const MARK: Mark = {
	hand: 'M12 64 C 12 40, 40 32, 38 52 C 36 66, 20 64, 28 53 C 36 42, 48 48, 52 56',
	steps: 'M52 56 H61 V44 H71 V56 H80 V36 H89',
	strokeWidth: 8,
	viewBox: '0 0 100 100'
};

/**
 * The mark cropped to its line, at its full width: the logo in the header and the footers, the
 * README's header and the loading state of a note.
 */
export const MARK_LINE_VIEWBOX = '4 28 92 46';

/**
 * The crop of the loop: the same drawing, unchanged, zoomed on the loop and the first step, with
 * a thicker line. The favicon (16 and 32 px), the app icon and the manifest icons.
 */
export const MARK_CROP: Mark = {
	hand: MARK.hand,
	steps: MARK.steps,
	strokeWidth: 10,
	viewBox: '6 22 62 62'
};

/**
 * The logo line under the signed-in header: the mark drawn out across the page, with no
 * symmetry. On the left half the hand, in navy, with two loops (one curling downward, then a
 * closed one upward like the mark's); on the right half the steps, in sky, all of one width,
 * of irregular heights, rising overall to the right. A 1200 × 24 box stretched to the page's
 * width, stroked at a constant 2.5 px (`vector-effect: non-scaling-stroke`). The long variant
 * of the line, like `HOME_LONG_LINE`.
 */
export const LOGO_LINE = {
	hand: 'M2 13 C 50 7, 100 18, 150 12 C 204 4, 236 23, 200 23 C 166 23, 176 6, 248 9 C 285 11, 330 26, 330 20.7 C 330 6.3, 369.2 1.5, 366.4 13.5 C 363.6 21.9, 341.2 20.7, 352.4 14.1 C 363.6 7.5, 380.4 11.1, 386 15.9 C 400 20, 460 20, 520 15 C 560 12, 600 16, 620 17',
	steps: 'M620 17 H692 V12 H764 V15 H836 V7 H908 V13 H980 V9 H1052 V16 H1124 V4 H1198',
	strokeWidth: 2.5,
	viewBox: '0 0 1200 24'
} as const;

/**
 * One drawing of the line on the homepage: the hand (the person's part), the steps (the
 * assistant's part), or both, the steps starting where the hand ends, in a box of its own.
 */
export interface LineDrawing {
	hand?: string;
	steps?: string;
	viewBox: string;
}

/*
 * The homepage's line comes in three variants, each in its own place, kept apart on purpose
 * (decision 0073): the short one of the hero's demo, the long one across the screen and the one
 * through the three steps. Every one is stroked at a constant `HOME_LINE_STROKE` px
 * (`vector-effect: non-scaling-stroke`), however it is scaled.
 */

/**
 * Short: the mock-up's own drawing, a hand with one loop, then steps of one width that
 * alternate between two heights. The irregular-steps rule of the long line does not apply here.
 * The stroke in the hero's demo, left of the caption between the answer and the note.
 */
export const HOME_SHORT_LINE = {
	hand: 'M8 6 C 8 22, 34 30, 44 20 C 52 12, 40 6, 36 16 C 32 28, 60 30, 80 30',
	steps: 'M80 30 H104 V18 H128 V30 H152 V18 H182',
	viewBox: '0 0 190 40'
} as const satisfies LineDrawing;

/**
 * Long: the full-width line of the header (`LOGO_LINE`) and of the top of the dark band, drawn
 * alike: the hand with two loops (one curling downward, then a closed one upward, the mark's own
 * loop), then steps all of one width, of irregular heights, rising overall to the right. This
 * one is the dark band's, stretched edge to edge.
 */
export const HOME_LONG_LINE = {
	hand: 'M0 38 C 80 19.6, 160 51.8, 240 33.4 C 286 15, 299.8 61, 263 61 C 226.2 61, 240 15, 313.6 28.8 C 336.6 33.4, 364.2 58.7, 364.2 47.2 C 364.2 19.6, 396.4 10.4, 394.1 33.4 C 391.8 49.5, 373.4 47.2, 382.6 34.6 C 391.8 21.9, 405.6 28.8, 410.2 38 C 437.8 47.2, 536.7 40.3, 600 38',
	steps: 'M600 38 H675 V28 H750 V33 H825 V20 H900 V27 H975 V22 H1050 V12 H1125 V6 H1200',
	viewBox: '0 0 1200 64'
} as const satisfies LineDrawing;

/**
 * The reference row of the three steps: 1120 units wide, 60 tall, with 52 px circles whose left
 * edges sit at 0, 373 and 746 and whose centres sit on the line's level (y 30).
 */
export const HOME_STEPS_ROW = {
	width: 1120,
	height: 60,
	circle: 52,
	circles: [0, 373, 746]
} as const;

/**
 * Three steps: one continuous line behind the three circles. From 1 to 2 the hand, with a big
 * loop like the logo's; right after 2 the hand turns into steps; the steps pass circle 3 at the
 * bottom, at the level of its centre, and only then rise.
 */
export const HOME_STEPS_LINE = {
	hand: 'M26 30 C 90 18, 200 56, 200 37.2 C 200 10.8, 261.6 2, 257.2 24 C 252.8 39.4, 217.6 37.2, 235.2 25.1 C 252.8 13, 279.2 19.6, 288 28.4 C 296.8 37.2, 340 34, 399 30 C 440 27, 470 42, 520 34',
	steps:
		'M520 34 H560 V24 H600 V31 H640 V18 H680 V25 H720 V30 H840 V17 H880 V23 H920 V10 H960 V16 H1000 V5 H1040 V12 H1080 V3 H1116',
	viewBox: `0 0 ${HOME_STEPS_ROW.width} ${HOME_STEPS_ROW.height}`
} as const satisfies LineDrawing;

/**
 * The same line on a phone, where the steps stack: three windows on it, each from one circle's
 * centre to the next one's (the last to the line's end), drawn beside its number. The hand after
 * 1, the hand turning into steps after 2, rising steps after 3.
 */
export const HOME_STEPS_WINDOWS: readonly LineDrawing[] = HOME_STEPS_ROW.circles.map(
	(left, i, all) => {
		const half = HOME_STEPS_ROW.circle / 2;
		const from = left + half;
		const to = i + 1 < all.length ? all[i + 1] + half : HOME_STEPS_ROW.width - 2;
		return {
			hand: HOME_STEPS_LINE.hand,
			steps: HOME_STEPS_LINE.steps,
			viewBox: `${from} 0 ${to - from} ${HOME_STEPS_ROW.height}`
		};
	}
);

/**
 * Who wrote a version, in the homepage's note history: the mark's hand loop for the person,
 * its steps for the assistant, each centred in a square box.
 */
export const HOME_WRITER_MARKS = {
	person: { hand: MARK.hand, viewBox: '8 28 48 48' },
	assistant: { steps: MARK.steps, viewBox: '46.5 22 48 48' }
} as const satisfies Record<string, LineDrawing>;

/** The stroke of every homepage line, in screen pixels. */
export const HOME_LINE_STROKE = 4;

export const BRAND_COLOURS = {
	navy: '#123E86',
	sky: '#89CDFC',
	sun: '#F7CD3A',
	ink: '#1A1D24',
	white: '#FFFFFF'
} as const;
