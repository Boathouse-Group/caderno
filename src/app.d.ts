import type { User, Session } from 'better-auth';

// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	namespace App {
		interface Locals {
			user?: User;
			session?: Session;
			/** The client address, resolved by the request hook with TRUSTED_PROXIES. */
			clientIp: string;
			/** The signed-in account is suspended: the request hook let this request through. */
			suspended?: boolean;
		}

		// interface Error {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
