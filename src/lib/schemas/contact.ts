import { z } from 'zod';

/** The "Talk to us" form on the companies page. */
export const contactSchema = z.object({
	name: z.string().trim().min(1).max(120),
	email: z.email().max(254),
	company: z.string().trim().min(1).max(160),
	message: z.string().trim().min(10).max(5000),
	/** Hidden from people. Bots that fill it are answered as usual and nothing is sent. */
	website: z.string().max(500).default('')
});

export type ContactInput = z.infer<typeof contactSchema>;
