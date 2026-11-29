/**
 * What may reach PostHog from the browser ([decision 0097](wiki/decisions/0097-product-analytics-and-session-replay-in-posthog.md)):
 * no note content, titles, folder names or paths, and nothing kept in the browser. The SDK
 * keeps its state in page memory, every text and input of a recording is masked, autocapture
 * keeps no text or attribute, and every URL becomes a route id on the way out. These functions
 * hold no PostHog code, so the unit tests and the server can import them.
 */
import type {
	CapturedNetworkRequest,
	CaptureResult,
	PostHogConfig,
	Properties
} from 'posthog-js/dist/module.slim.no-external';
import { routePattern, scrubUrl } from '#lib/sentry/scrub.ts';

/** The app's own address that the browser sends to; the server forwards to PostHog. */
export const ANALYTICS_PATH = '/eventos';

/**
 * Attributes a recording keeps as they are: layout, state and styling, never a value a person
 * wrote. Every other attribute (`href`, `title`, `alt`, `aria-label`, `placeholder`, `value`,
 * `id`, `data-*`, `content`, `action`…) is masked.
 */
const KEPT_ATTRIBUTES = new Set([
	'_cssText',
	'aria-checked',
	'aria-current',
	'aria-disabled',
	'aria-expanded',
	'aria-haspopup',
	'aria-hidden',
	'aria-modal',
	'aria-pressed',
	'aria-selected',
	'charset',
	'checked',
	'class',
	'cols',
	'colspan',
	'cx',
	'cy',
	'd',
	'data-orientation',
	'data-side',
	'data-state',
	'dir',
	'disabled',
	'fill',
	'height',
	'hidden',
	'inert',
	'lang',
	'media',
	'method',
	'open',
	'points',
	'r',
	'readonly',
	'rel',
	'required',
	'role',
	'rows',
	'rowspan',
	'rx',
	'ry',
	'selected',
	'stroke',
	'stroke-linecap',
	'stroke-linejoin',
	'stroke-width',
	'style',
	'tabindex',
	'transform',
	'type',
	'viewBox',
	'width',
	'x',
	'x1',
	'x2',
	'xmlns',
	'y',
	'y1',
	'y2'
]);

/** What a masked attribute becomes in a recording. */
export const MASKED = '*';

/** A recording's attribute: kept when it is layout or styling, or a built file of the app. */
export function maskAttribute(name: string, value: string): string {
	if (KEPT_ATTRIBUTES.has(name)) return value;
	if ((name === 'href' || name === 'src') && value.startsWith('/_app/')) return value;
	return MASKED;
}

/**
 * A URL as PostHog may see it. On this origin (or relative) its path becomes a route id and its
 * query and fragment go; another site keeps only its origin.
 */
export function analyticsUrl(value: string, origin: string): string {
	if (value === '$direct' || value === '') return value;
	let url: URL;
	try {
		url = new URL(value, origin);
	} catch {
		return '[url]';
	}
	if (url.origin === origin) return scrubUrl(url.href);
	return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : '[url]';
}

const TITLE_KEY = /title/i;
const URL_KEY = /url|href|referrer/i;
const PATH_KEY = /pathname/i;
/** Autocapture's text and link of the clicked element. */
const ELEMENT_TEXT_KEYS = new Set(['$el_text', '$external_click_url']);
/** What an autocaptured element keeps: where it sits, never its text or attributes. */
const ELEMENT_KEPT = new Set(['tag_name', 'nth_child', 'nth_of_type', 'order']);
/** A recording's data: its URLs are masked by the recorder (`maskNetworkRequest`). */
const RECORDING_DATA = '$snapshot_data';
/** Where the SDK sends (`api_host`): the app's own `/eventos`. */
const API_HOST = '$lib_custom_api_host';

function scrubElements(elements: unknown): unknown {
	if (!Array.isArray(elements)) return [];
	return elements.map((element: unknown) =>
		element && typeof element === 'object'
			? Object.fromEntries(Object.entries(element).filter(([key]) => ELEMENT_KEPT.has(key)))
			: {}
	);
}

const TAG_NAME = /^[a-z][a-z0-9-]{0,40}$/i;

/** Where an element's attributes begin: a class never holds a quote, so this is never a class. */
const ATTRIBUTES_START = /:[^"=:;]+="/;
/** One `key="value"` pair; a quote inside a value is escaped as `\"`. */
const ATTRIBUTE = /([^"=]+)="((?:[^"\\]|\\.)*)"/y;
const DIGITS = /^\d{1,6}$/;

/** The chain's elements: split on `;` outside quotes. */
function splitChain(chain: string): string[] {
	const parts: string[] = [];
	let start = 0;
	let quoted = false;
	for (let i = 0; i < chain.length; i++) {
		const char = chain[i];
		if (char === '\\') i++;
		else if (char === '"') quoted = !quoted;
		else if (char === ';' && !quoted) {
			parts.push(chain.slice(start, i));
			start = i + 1;
		}
	}
	parts.push(chain.slice(start));
	return parts;
}

/** One element as the SDK writes it, reduced to its tag and position; null when it does not parse. */
function keepElement(element: string): string | null {
	const tag = /^[A-Za-z][A-Za-z0-9-]{0,40}(?=[.:])/.exec(element)?.[0];
	const start = ATTRIBUTES_START.exec(element);
	if (!tag || !TAG_NAME.test(tag) || !start) return null;
	const counts: Record<string, string> = {};
	let at = start.index + 1;
	while (at < element.length) {
		ATTRIBUTE.lastIndex = at;
		const pair = ATTRIBUTE.exec(element);
		if (!pair) return null;
		if (pair[1] === 'nth-child' || pair[1] === 'nth-of-type') {
			if (!DIGITS.test(pair[2])) return null;
			counts[pair[1]] = pair[2];
		}
		at = ATTRIBUTE.lastIndex;
	}
	return `${tag}:nth-child="${Number(counts['nth-child'] ?? 0)}"nth-of-type="${Number(counts['nth-of-type'] ?? 0)}"`;
}

/**
 * `$elements_chain`, the SDK's string of the clicked element and its ancestors
 * (`tag.class:key="value"key="value"`, elements joined by `;`). It is rebuilt in the same
 * format from each element's tag name and its `nth-child` and `nth-of-type` counts only, so no
 * class, id, text, link or other attribute value can pass. An element that does not parse is
 * dropped, and a chain left empty goes.
 */
function elementsChain(chain: unknown): string | undefined {
	if (typeof chain !== 'string') return undefined;
	const kept = splitChain(chain)
		.map(keepElement)
		.filter((element) => element !== null);
	return kept.length > 0 ? kept.join(';') : undefined;
}

/** A value that names a place: an absolute URL or a path. */
const URL_LIKE = /^(?:[a-z][a-z\d+.-]*:\/\/|\/)/i;

function scrubValue(key: string, value: unknown, origin: string, depth: number): unknown {
	if (typeof value === 'string') {
		if (PATH_KEY.test(key) && value.startsWith('/')) return routePattern(value);
		if ((URL_KEY.test(key) && URL_LIKE.test(value)) || value.startsWith(`${origin}/`)) {
			return analyticsUrl(value, origin);
		}
		return value;
	}
	if (key === '$elements') return scrubElements(value);
	if (value && typeof value === 'object' && !Array.isArray(value) && depth < 4) {
		return scrubProperties(value, origin, depth + 1);
	}
	return value;
}

/**
 * Properties as PostHog may see them: no title, no text of an element, `$elements_chain`
 * rebuilt to tags and positions only, and every URL, path and
 * referrer as `analyticsUrl` makes it; the same inside `$set`, `$set_once` and the like.
 * `$initial_person_info` keeps its URL as `u` and its referrer as `r`.
 */
export function scrubProperties(properties: Properties, origin: string, depth = 0): Properties {
	const scrubbed: Properties = {};
	for (const [key, value] of Object.entries(properties) as [string, unknown][]) {
		if (TITLE_KEY.test(key) || ELEMENT_TEXT_KEYS.has(key)) continue;
		if (key === '$elements_chain') {
			const chain = elementsChain(value);
			if (chain !== undefined) scrubbed[key] = chain;
		} else if (key === RECORDING_DATA || key === API_HOST) {
			scrubbed[key] = value;
		} else if (key === '$initial_person_info' && value && typeof value === 'object') {
			const info = value as { r?: unknown; u?: unknown };
			scrubbed[key] = {
				...(typeof info.r === 'string' ? { r: analyticsUrl(info.r, origin) } : {}),
				...(typeof info.u === 'string' ? { u: analyticsUrl(info.u, origin) } : {})
			};
		} else {
			scrubbed[key] = scrubValue(key, value, origin, depth);
		}
	}
	return scrubbed;
}

/** The SDK's `before_send`: every event, the recording's included, goes out scrubbed. */
export function scrubEvent(event: CaptureResult | null, origin: string): CaptureResult | null {
	if (!event) return null;
	return {
		...event,
		properties: scrubProperties(event.properties, origin),
		...(event.$set ? { $set: scrubProperties(event.$set, origin) } : {}),
		...(event.$set_once ? { $set_once: scrubProperties(event.$set_once, origin) } : {})
	};
}

/**
 * The recorder's URLs (its page addresses, and the network requests it would record) as route
 * ids, without headers or bodies. The recorder calls it with `{ name: url }` for each page URL.
 */
export function maskNetworkRequest(
	request: CapturedNetworkRequest,
	origin: string
): CapturedNetworkRequest {
	return {
		...request,
		name: analyticsUrl(request.name, origin),
		requestHeaders: undefined,
		responseHeaders: undefined,
		requestBody: null,
		responseBody: null
	};
}

/**
 * The browser SDK's options. Every switch that could send a person's content, keep something in
 * the browser or load code from elsewhere is set here, so the project's settings in PostHog
 * cannot turn it on.
 */
export function postHogOptions(origin: string): Partial<PostHogConfig> {
	return {
		api_host: `${origin}${ANALYTICS_PATH}`,
		defaults: '2026-08-30',
		// No cookie, localStorage or sessionStorage: ids and session live in page memory.
		persistence: 'memory',
		person_profiles: 'identified_only',
		// Each page load starts a new anonymous id in memory: identify() does not merge it into
		// the person, which keeps only the opaque id.
		reuseAnonymousId: true,
		internal_or_test_user_hostname: null,
		// The bundle has the recorder; nothing is fetched from PostHog's asset host.
		disable_external_dependency_loading: true,
		opt_in_site_apps: false,
		advanced_disable_feature_flags: true,
		disable_surveys: true,
		disable_product_tours: true,
		disable_conversations: true,
		disable_web_experiments: true,
		// Sentry reports errors; web vitals and network timing carry URLs.
		capture_exceptions: false,
		capture_performance: false,
		capture_dead_clicks: false,
		capture_heatmaps: false,
		logs: { captureConsoleLogs: false },
		// Page views come from the layout after each navigation (browser.ts), once the identity
		// matches the page: the first page after signing out is no longer the person's.
		capture_pageview: false,
		capture_pageleave: true,
		// Autocapture: which element was clicked, never its text or attributes.
		autocapture: { capture_copied_text: false },
		mask_all_text: true,
		mask_all_element_attributes: true,
		mask_personal_data_properties: true,
		disable_capture_url_hashes: true,
		enable_recording_console_log: false,
		session_recording: {
			maskAllInputs: true,
			maskTextSelector: '*',
			maskAttributeFn: (name, value) => maskAttribute(name, value),
			maskCapturedNetworkRequestFn: (request) => maskNetworkRequest(request, origin),
			recordHeaders: false,
			recordBody: false,
			captureCanvas: { recordCanvas: false },
			captureJsonLd: false,
			collectFonts: false,
			recordCrossOriginIframes: false,
			// Drops scripts (the page's data travels in one), comments and the head's meta tags.
			slimDOMOptions: 'all'
		},
		before_send: (event) => scrubEvent(event, origin)
	};
}
