import { describe, expect, it } from 'vitest';
import type { CaptureResult } from 'posthog-js/dist/module.slim.no-external';
import {
	analyticsUrl,
	maskAttribute,
	maskNetworkRequest,
	MASKED,
	postHogOptions,
	scrubEvent,
	scrubProperties
} from './options';

const ORIGIN = 'https://caderno.example';

function event(
	properties: Record<string, unknown>,
	extra: Partial<CaptureResult> = {}
): CaptureResult {
	return { uuid: '1', event: '$pageview', properties, ...extra };
}

describe('URLs as PostHog sees them', () => {
	it('turns paths of the app into route ids, without query or fragment', () => {
		expect(analyticsUrl(`${ORIGIN}/notes/Diário/Ana.md?x=1#t`, ORIGIN)).toBe(
			`${ORIGIN}/notes/[...path]`
		);
		expect(analyticsUrl(`${ORIGIN}/search?q=segredo`, ORIGIN)).toBe(`${ORIGIN}/search`);
		expect(analyticsUrl(`${ORIGIN}/folder/Projetos`, ORIGIN)).toBe(`${ORIGIN}/folder/[...path]`);
		expect(analyticsUrl('/convite/abc123', ORIGIN)).toBe(`${ORIGIN}/convite/[code]`);
		expect(analyticsUrl(`${ORIGIN}/precos`, ORIGIN)).toBe(`${ORIGIN}/precos`);
	});

	it('keeps only the origin of another site, and leaves a direct visit alone', () => {
		expect(analyticsUrl('https://www.google.com/search?q=ana', ORIGIN)).toBe(
			'https://www.google.com'
		);
		expect(analyticsUrl('$direct', ORIGIN)).toBe('$direct');
		expect(analyticsUrl('javascript:alert(1)', ORIGIN)).toBe('[url]');
	});
});

describe('event properties', () => {
	const props = {
		$current_url: `${ORIGIN}/notes/Segredo.md`,
		$pathname: '/notes/Segredo.md',
		$host: 'caderno.example',
		$referrer: `${ORIGIN}/folder/Segredo`,
		$referring_domain: 'caderno.example',
		$prev_pageview_pathname: '/history/Segredo.md',
		$session_entry_url: `${ORIGIN}/search?q=segredo`,
		title: 'Segredo — Caderno',
		$title: 'Segredo',
		$el_text: 'Segredo',
		$external_click_url: 'https://example.org/segredo',
		$elements: [
			{ tag_name: 'a', $el_text: 'Segredo', attr__href: '/notes/Segredo.md', nth_child: 2 }
		],
		$initial_person_info: {
			r: 'https://www.google.com/?q=segredo',
			u: `${ORIGIN}/notes/Segredo.md`
		},
		$browser: 'Chrome',
		$sdk_debug_replay_url_trigger_status: 'trigger_disabled'
	};

	it('has no title, no element text, and every URL and path as a route id', () => {
		const scrubbed = scrubProperties(props, ORIGIN);
		expect(scrubbed).toEqual({
			$current_url: `${ORIGIN}/notes/[...path]`,
			$pathname: '/notes/[...path]',
			$host: 'caderno.example',
			$referrer: `${ORIGIN}/folder/[...path]`,
			$referring_domain: 'caderno.example',
			$prev_pageview_pathname: '/history/[...path]',
			$session_entry_url: `${ORIGIN}/search`,
			$elements: [{ tag_name: 'a', nth_child: 2 }],
			$initial_person_info: { r: 'https://www.google.com', u: `${ORIGIN}/notes/[...path]` },
			$browser: 'Chrome',
			$sdk_debug_replay_url_trigger_status: 'trigger_disabled'
		});
		expect(JSON.stringify(scrubbed)).not.toContain('Segredo');
		expect(JSON.stringify(scrubbed)).not.toContain('segredo');
	});

	it('rebuilds a raw $elements_chain to tags and positions, with no $elements sent', () => {
		const chain =
			'a.link.Segredo.hover:bg-x:attr__href="/notes/Segredo.md"attr_id="segredo"href="/notes/Segredo.md"nth-child="2"nth-of-type="1"text="Segredo; \\"nth-child=\\"9\\""' +
			';div.card:attr__data-x="a;b"nth-child="1"nth-of-type="3"';
		const scrubbed = scrubProperties({ $elements_chain: chain }, ORIGIN);
		expect(scrubbed.$elements_chain).toBe(
			'a:nth-child="2"nth-of-type="1";div:nth-child="1"nth-of-type="3"'
		);
		expect(JSON.stringify(scrubbed)).not.toMatch(/Segredo|segredo|href|card|link|bg-x/i);
	});

	it('drops an element of $elements_chain that does not parse, and the chain when none does', () => {
		expect(
			scrubProperties(
				{
					$elements_chain:
						'a:nth-child="2"nth-of-type="1";div"x:nth-child="1"nth-of-type="1";span:nth-child="x1"nth-of-type="1";' +
						'p:nth-child="1"nth-of-type="1"text="broken'
				},
				ORIGIN
			).$elements_chain
		).toBe('a:nth-child="2"nth-of-type="1"');
		for (const chain of ['', 'Segredo', 'a:text="Segredo"extra', ':nth-child="1"', 'a;b;c']) {
			const scrubbed = scrubProperties({ $elements_chain: chain }, ORIGIN);
			expect('$elements_chain' in scrubbed, chain).toBe(false);
		}
		expect(scrubProperties({ $elements_chain: 7 }, ORIGIN)).toEqual({});
	});

	it('scrubs $set and $set_once too, and any value that is a URL of the app', () => {
		const scrubbed = scrubEvent(
			event(
				{ $set: { $current_url: `${ORIGIN}/notes/A.md` }, note: `${ORIGIN}/notes/A.md` },
				{
					$set: { $pathname: '/notes/A.md' },
					$set_once: { $initial_current_url: `${ORIGIN}/notes/A.md`, $initial_title: 'A' }
				}
			),
			ORIGIN
		)!;
		expect(scrubbed.properties).toEqual({
			$set: { $current_url: `${ORIGIN}/notes/[...path]` },
			note: `${ORIGIN}/notes/[...path]`
		});
		expect(scrubbed.$set).toEqual({ $pathname: '/notes/[...path]' });
		expect(scrubbed.$set_once).toEqual({ $initial_current_url: `${ORIGIN}/notes/[...path]` });
	});

	it("leaves a recording's data to the recorder's own masking", () => {
		const data = [{ type: 2, data: { href: 'kept as the recorder made it' } }];
		const scrubbed = scrubEvent(event({ $snapshot_data: data }, { event: '$snapshot' }), ORIGIN)!;
		expect(scrubbed.properties.$snapshot_data).toBe(data);
		expect(scrubEvent(null, ORIGIN)).toBeNull();
	});
});

describe('the recording', () => {
	it('keeps layout and styling attributes and masks every other one', () => {
		for (const name of ['class', 'style', '_cssText', 'role', 'type', 'aria-expanded', 'd']) {
			expect(maskAttribute(name, 'value'), name).toBe('value');
		}
		for (const name of ['href', 'title', 'alt', 'aria-label', 'placeholder', 'value', 'id']) {
			expect(maskAttribute(name, 'Segredo'), name).toBe(MASKED);
		}
		expect(maskAttribute('data-path', 'Segredo.md')).toBe(MASKED);
		expect(maskAttribute('content', 'Segredo')).toBe(MASKED);
		expect(maskAttribute('href', '/_app/immutable/assets/app.css')).toBe(
			'/_app/immutable/assets/app.css'
		);
		expect(maskAttribute('href', '/notes/Segredo.md')).toBe(MASKED);
	});

	it('records page URLs as route ids and no request headers or bodies', () => {
		const masked = maskNetworkRequest(
			{
				name: `${ORIGIN}/notes/Segredo.md/__data.json?x`,
				requestHeaders: { cookie: 'a' },
				responseHeaders: { 'set-cookie': 'b' },
				requestBody: 'Segredo',
				responseBody: 'Segredo'
			} as never,
			ORIGIN
		);
		expect(masked.name).toBe(`${ORIGIN}/notes/[...path]`);
		expect(masked.requestHeaders).toBeUndefined();
		expect(masked.responseHeaders).toBeUndefined();
		expect(masked.requestBody).toBeNull();
		expect(masked.responseBody).toBeNull();
	});
});

describe('the SDK options', () => {
	const options = postHogOptions(ORIGIN);

	it('send through the app, keep nothing in the browser and load nothing from PostHog', () => {
		expect(options.api_host).toBe(`${ORIGIN}/eventos`);
		expect(options.persistence).toBe('memory');
		expect(options.reuseAnonymousId).toBe(true);
		// Page views come from the layout, after the identity follows the page.
		expect(options.capture_pageview).toBe(false);
		expect(scrubProperties({ $lib_custom_api_host: `${ORIGIN}/eventos` }, ORIGIN)).toEqual({
			$lib_custom_api_host: `${ORIGIN}/eventos`
		});
		expect(options.disable_external_dependency_loading).toBe(true);
		expect(options.defaults).toBe('2026-08-30');
	});

	it('mask every text and input, and record no console, network or canvas', () => {
		const recording = options.session_recording!;
		expect(recording.maskAllInputs).toBe(true);
		expect(recording.maskTextSelector).toBe('*');
		expect(recording.recordHeaders).toBe(false);
		expect(recording.recordBody).toBe(false);
		expect(recording.captureCanvas?.recordCanvas).toBe(false);
		expect(recording.captureJsonLd).toBe(false);
		expect(options.enable_recording_console_log).toBe(false);
		expect(options.capture_performance).toBe(false);
		expect(options.logs?.captureConsoleLogs).toBe(false);
	});

	it('autocapture no text or attribute, and capture no errors, heatmaps or dead clicks', () => {
		expect(options.mask_all_text).toBe(true);
		expect(options.mask_all_element_attributes).toBe(true);
		expect(options.capture_exceptions).toBe(false);
		expect(options.capture_heatmaps).toBe(false);
		expect(options.capture_dead_clicks).toBe(false);
		expect(options.disable_surveys).toBe(true);
	});
});
