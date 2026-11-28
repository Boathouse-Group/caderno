import { createAuthClient } from 'better-auth/client';
import { passkeyClient } from '@better-auth/passkey/client';

/** Browser-side calls to Better Auth, used only for passkeys (WebAuthn runs in the browser). */
export const authClient = createAuthClient({ plugins: [passkeyClient()] });
