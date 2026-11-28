import { dev } from '$app/env';
import { DEV_TOOLS } from '$app/env/private';

/**
 * Development-only tools: simulating a failed payment and running the email scheduler at a
 * chosen moment. On under `pnpm dev` unless DEV_TOOLS is `off`; a build needs DEV_TOOLS=on
 * (the end-to-end tests in CI). Never on in production.
 */
export const devToolsEnabled: boolean = DEV_TOOLS ?? dev;
