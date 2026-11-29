<script module lang="ts">
	import { page } from '$app/state';
	import type { RouteId } from '$app/types';
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import SiteHeader from './SiteHeader.svelte';

	/** Puts the story on a page of the app, as the header reads it from `$app/state`. */
	const at = (pathname: string, routeId: RouteId) => () => {
		page.url = new URL(pathname, location.origin);
		page.route = { id: routeId };
	};

	const { Story } = preview.meta({
		component: SiteHeader,
		args: { user: null },
		parameters: { layout: 'fullscreen' },
		beforeEach: at('/', '/')
	});
</script>

<Story name="Signed out" />
<Story name="On the pricing page" beforeEach={at('/precos', '/precos')} />
<Story name="On the sign-in page" beforeEach={at('/login', '/login')} />
<Story name="During setup" beforeEach={at('/setup', '/setup')} />
<Story
	name="Signed in, in the notes"
	args={{ user: { id: 'user-1' } }}
	beforeEach={at('/notes', '/(notebook)/notes')}
/>
<Story
	name="Signed in, in the settings"
	args={{ user: { id: 'user-1' } }}
	beforeEach={at('/settings/connections', '/settings/connections')}
/>
<Story
	name="Phone menu"
	args={{ user: { id: 'user-1' } }}
	beforeEach={at('/notes', '/(notebook)/notes')}
	globals={{ viewport: { value: 'mobile1', isRotated: false } }}
	play={async ({ canvas, userEvent }) => {
		const button = canvas.getByRole('button', { name: m.nav_menu() });
		await userEvent.click(button);
		await expect(button).toHaveAttribute('aria-expanded', 'true');
		await expect(canvas.getByRole('link', { name: m.nav_settings() })).toBeVisible();
		await userEvent.keyboard('{Escape}');
		await expect(button).toHaveAttribute('aria-expanded', 'false');
	}}
/>
<Story name="English" args={{ user: { id: 'user-1' } }} globals={{ locale: 'en' }} />
