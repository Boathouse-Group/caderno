import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { connectSchema } from '#lib/schemas/auth.ts';

/**
 * The choices of the connect page as they were posted, for a step that is not "Allow" (the
 * recent sign-in's code steps without JavaScript): the page comes back showing exactly what
 * the person chose. Values that do not validate never come back as something wider: the
 * narrowest choice is shown instead, read only with no folder selected, and the person chooses
 * again.
 */
export async function carriedChoices(request: Request, fallbackName: string) {
	const posted = await superValidate(request, zod4(connectSchema), { errors: false });
	if (posted.valid) return posted;
	const name = typeof posted.data.name === 'string' ? posted.data.name.trim() : '';
	return superValidate(
		{
			name: name && name.length <= 60 ? name : fallbackName.slice(0, 60),
			access: 'read',
			folders: 'some',
			folderIds: [],
			replace: true
		},
		zod4(connectSchema),
		{ errors: false }
	);
}
