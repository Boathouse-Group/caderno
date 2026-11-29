<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import type { GuideClient } from '#lib/onboarding/clients.ts';
	import { connectionGuide, type GuideContext } from '#lib/onboarding/guides.ts';
	import ConnectionGuide from './ConnectionGuide.svelte';

	const ORIGIN = 'https://caderno.io';
	/** As `guideContext()` builds it on the server (src/lib/server/onboarding/guides.ts). */
	const CONTEXT: GuideContext = {
		connectorUrl: `${ORIGIN}/mcp`,
		oauth: {
			authorizationUrl: `${ORIGIN}/api/auth/oauth2/authorize`,
			tokenUrl: `${ORIGIN}/api/auth/oauth2/token`,
			scopes: 'openid profile email offline_access',
			resourceParameter: `&resource=${encodeURIComponent(`${ORIGIN}/mcp`)}`,
			host: 'caderno.io'
		}
	};

	const { Story } = preview.meta({
		component: ConnectionGuide,
		args: {
			guide: connectionGuide('claude', CONTEXT),
			connectorUrl: CONTEXT.connectorUrl,
			level: 1
		}
	});
</script>

<!-- The guide is built at render time, so its words follow the language. -->
{#snippet guidePage(
	args: { connectorUrl: string; level: 1 | 3 },
	client: GuideClient,
	settings = false
)}
	<div class="flex max-w-4xl flex-col gap-8">
		<ConnectionGuide
			{...args}
			guide={connectionGuide(client, CONTEXT)}
			level={settings ? 3 : 1}
			createHref={settings ? { token: '#new-token', client: '#new-client' } : undefined}
		/>
	</div>
{/snippet}

<Story name="Claude, public page">
	{#snippet template(args)}{@render guidePage(args, 'claude')}{/snippet}
</Story>
<Story name="ChatGPT, in the settings">
	{#snippet template(args)}{@render guidePage(args, 'chatgpt', true)}{/snippet}
</Story>
<Story name="Claude Code, with a command">
	{#snippet template(args)}{@render guidePage(args, 'claude-code')}{/snippet}
</Story>
<Story name="Gemini Enterprise, with fields">
	{#snippet template(args)}{@render guidePage(args, 'gemini-enterprise', true)}{/snippet}
</Story>
<Story name="English" globals={{ locale: 'en' }}>
	{#snippet template(args)}{@render guidePage(args, 'cursor')}{/snippet}
</Story>
