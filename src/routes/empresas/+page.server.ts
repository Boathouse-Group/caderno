import { fail } from '@sveltejs/kit';
import { message, superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { getLocale } from '#lib/paraglide/runtime.js';
import { logger } from '#lib/server/logger.ts';
import { contactEnabled, sendContactMessage } from '#lib/server/site/contact.ts';
import { contactSchema } from '#lib/schemas/contact.ts';
import { enforce, RateLimitError } from '#lib/server/rate-limit/limiter.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({
	contact: contactEnabled(),
	form: await superValidate(zod4(contactSchema))
});

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await superValidate(request, zod4(contactSchema));
		if (!contactEnabled()) return fail(404, { form });
		if (!form.valid) return fail(400, { form });
		try {
			await enforce([['contact_ip', locals.clientIp]]);
		} catch (err) {
			if (err instanceof RateLimitError) return message(form, { kind: 'limited' }, { status: 429 });
			throw err;
		}
		try {
			await sendContactMessage(form.data, getLocale());
		} catch (err) {
			logger.error({ err }, 'contact form: message not sent');
			return message(form, { kind: 'error' }, { status: 500 });
		}
		return message(form, { kind: 'sent', email: form.data.email });
	}
};
