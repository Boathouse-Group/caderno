import { getLocale } from '#lib/paraglide/runtime.js';
import { legalPage } from '#lib/server/legal/legal.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => legalPage('docs/connector', getLocale());
