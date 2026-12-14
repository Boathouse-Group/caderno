import { error, fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms/server';
import { zod4 } from 'sveltekit-superforms/adapters';
import { NoteError, siteScope } from '#lib/server/notes/scope.ts';
import {
	acceptShare,
	acceptShareSkills,
	declineShare,
	leaveShare,
	listMounts,
	listPendingShares,
	ShareError
} from '#lib/server/sharing/sharing.ts';
import { siteMountPath } from '#lib/notes/mount-path.ts';
import { noteNameFromPath } from '#lib/markdown/extract.ts';
import { sharedSkills, skillMarkdown } from '#lib/server/skills/skills.ts';
import { acceptSkillsSchema, shareIdSchema } from '#lib/schemas/settings.ts';
import { appPaths } from '#lib/paths.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	if (!locals.user) redirect(303, appPaths.login);
	const scope = siteScope(locals.user.id);
	const [mounts, skills, pending] = await Promise.all([
		listMounts(locals.user.id),
		sharedSkills(scope),
		listPendingShares(locals.user.id)
	]);
	return {
		pending: pending.map(({ id, folderName, ownerName, ownerEmail, access }) => ({
			id,
			folderName,
			ownerName,
			ownerEmail,
			access
		})),
		// The team space has its own page (/settings/team).
		mounts: mounts
			.filter((mt) => mt.kind === 'share')
			.map((mt) => {
				const s = skills.find((k) => k.mount.shareId === mt.shareId);
				return {
					shareId: mt.shareId,
					mount: mt.mount,
					path: siteMountPath(mt),
					ownerName: mt.ownerName,
					access: mt.access,
					skills: s
						? {
								fingerprint: s.fingerprint,
								accepted: s.accepted,
								// The whole text that becomes active once accepted, unrendered: a rendered
								// view would hide comments, raw HTML and link definitions. The skills
								// extension can cut the end of a long description or name.
								items: s.skills.map((k) => ({
									name: k.name,
									description: k.description,
									path: k.path,
									source: skillMarkdown(k)
								})),
								// A playbook is accepted with the skills, as the note's own text.
								playbooks: s.playbooks.map((p) => ({
									name: noteNameFromPath(p.path),
									path: p.path,
									source: p.content
								}))
							}
						: null
				};
			})
	};
};

export const actions: Actions = {
	/** The recipient's yes to a pending share. Its skills keep their own acceptance below. */
	acceptShare: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(shareIdSchema));
		if (!form.valid) return fail(400, { form });
		const name = (await listPendingShares(locals.user.id)).find(
			(p) => p.id === form.data.id
		)?.folderName;
		try {
			const { mount, path } = await acceptShare(locals.user.id, form.data.id);
			return { form, answered: { kind: 'accepted' as const, name: name ?? mount, path } };
		} catch (err) {
			if (err instanceof ShareError) error(404, 'not_found');
			if (err instanceof NoteError && err.code === 'busy') return fail(503, { form, busy: true });
			throw err;
		}
	},

	declineShare: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(shareIdSchema));
		if (!form.valid) return fail(400, { form });
		const name =
			(await listPendingShares(locals.user.id)).find((p) => p.id === form.data.id)?.folderName ??
			'';
		try {
			await declineShare(locals.user.id, form.data.id);
			return { form, answered: { kind: 'declined' as const, name, path: '' } };
		} catch (err) {
			if (err instanceof ShareError) error(404, 'not_found');
			throw err;
		}
	},

	accept: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(acceptSkillsSchema));
		if (!form.valid) return fail(400, { form });
		// Accept only the exact set the person saw: if the owner changed it meanwhile, ask again.
		const current = (await sharedSkills(siteScope(locals.user.id))).find(
			(s) => s.mount.shareId === form.data.id
		);
		if (!current || current.fingerprint !== form.data.fingerprint) {
			return fail(409, { form, changed: true });
		}
		await acceptShareSkills(locals.user.id, form.data.id, form.data.fingerprint);
		return { form };
	},

	leave: async ({ request, locals }) => {
		if (!locals.user) error(401, 'not_signed_in');
		const form = await superValidate(request, zod4(shareIdSchema));
		if (!form.valid) return fail(400, { form });
		try {
			await leaveShare(locals.user.id, form.data.id);
		} catch (err) {
			if (err instanceof ShareError) error(404, 'not_found');
			throw err;
		}
		return { form };
	}
};
