import { PUBLIC_POSTHOG_KEY } from '$app/env/public';

type Analytics = typeof import('./browser.ts');

let loading: Promise<Analytics | undefined> | undefined;

/**
 * PostHog in the browser, only with a key: without one the browser never loads its code and
 * sends nothing (decision 0097). The first call loads and starts it; later calls share it.
 */
export function analytics(): Promise<Analytics | undefined> | undefined {
	const key = PUBLIC_POSTHOG_KEY;
	if (!key || typeof window === 'undefined') return undefined;
	loading ??= import('./browser.ts').then(
		(module) => {
			module.startPostHog(key);
			return module;
		},
		() => undefined
	);
	return loading;
}
