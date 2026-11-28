import { cpSync, existsSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

/** The part of the Sentry CLI's SDK that the upload uses. */
interface SentrySdk {
	release: { create(params: { orgVersion: string; project?: string }): Promise<unknown> };
	sourcemap: {
		upload(params: {
			directory: string;
			release: string;
			urlPrefix: string;
			noRewrite: boolean;
		}): Promise<unknown>;
	};
}

interface SentryCli {
	createSentrySDK(options: {
		token: string;
		org?: string;
		project?: string;
		url?: string;
	}): SentrySdk;
}

export interface UploadOptions {
	/** The directory with the built files and their maps. */
	directory: string;
	release: string;
	/** Where the files are served, as the URL prefix of the upload (`~/_app/`). */
	urlPrefix: string;
	token: string;
	org?: string;
	project?: string;
	/** Sentry's address, for a self-hosted Sentry (and for tests). */
	url?: string;
}

/**
 * The Sentry CLI is a dependency of Sentry's bundler plugin, which `@sentry/sveltekit` brings,
 * so it is found from there.
 */
async function loadCli(): Promise<SentryCli> {
	const fromHere = createRequire(import.meta.url);
	const fromKit = createRequire(fromHere.resolve('@sentry/sveltekit/package.json'));
	const fromPlugins = createRequire(fromKit.resolve('@sentry/bundler-plugins/package.json'));
	return (await import(pathToFileURL(fromPlugins.resolve('sentry')).href)) as SentryCli;
}

/**
 * Uploads the built files and maps in `directory` for `release`, as they are. The CLI would
 * otherwise inject a debug-ID snippet into the files it uploads (a new first line, which shifts
 * every position in the map by one line), and the files that are served have none.
 */
export async function uploadSourceMaps(options: UploadOptions): Promise<void> {
	if (!options.release) throw new Error('A release names what the source maps belong to');
	const cli = await loadCli();
	const sdk = cli.createSentrySDK({
		token: options.token,
		org: options.org,
		project: options.project,
		url: options.url
	});
	await sdk.release.create({ orgVersion: options.release, project: options.project });
	await sdk.sourcemap.upload({
		directory: options.directory,
		release: options.release,
		urlPrefix: options.urlPrefix,
		noRewrite: true
	});
}

/**
 * Copies the `built` directory to `options.directory` and uploads the copy. Without a `built`
 * directory (the build failed before it wrote one) it only clears the copy and returns false,
 * so the build's own error is the one that shows.
 */
export async function uploadBuiltSourceMaps(
	built: string,
	options: UploadOptions
): Promise<boolean> {
	rmSync(options.directory, { recursive: true, force: true });
	if (!existsSync(built)) return false;
	cpSync(built, options.directory, { recursive: true });
	await uploadSourceMaps(options);
	return true;
}
