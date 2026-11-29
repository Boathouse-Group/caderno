/**
 * `$app/env/public` in Storybook: the brand and the source link as the hosted service sets them,
 * and no Sentry or PostHog key, so a story never reports anything.
 */
export const PUBLIC_APP_NAME = 'Caderno';
export const PUBLIC_SOURCE_URL = 'https://github.com/Boathouse-Group/caderno';
export const PUBLIC_SENTRY_DSN: string | undefined = undefined;
export const PUBLIC_POSTHOG_KEY: string | undefined = undefined;
export const PUBLIC_POSTHOG_HOST: string | undefined = undefined;
