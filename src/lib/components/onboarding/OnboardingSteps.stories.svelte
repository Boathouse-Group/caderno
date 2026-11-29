<script module lang="ts">
	import { expect } from 'storybook/test';
	import preview from '#storybook/preview.ts';
	import { m } from '#lib/paraglide/messages.js';
	import OnboardingSteps from './OnboardingSteps.svelte';

	const { Story } = preview.meta({
		component: OnboardingSteps,
		args: {
			connectorUrl: 'https://caderno.io/mcp',
			connected: false,
			firstNote: null,
			activated: false
		}
	});
</script>

{#snippet column(args: {
	connectorUrl: string;
	connected: boolean;
	firstNote: string | null;
	activated: boolean;
})}
	<div class="max-w-4xl"><OnboardingSteps {...args} /></div>
{/snippet}

<Story
	name="Waiting for the assistant"
	template={column}
	play={async ({ canvas }) => {
		await expect(canvas.getByTestId('onboarding-status')).toHaveTextContent(m.onboarding_waiting());
	}}
/>
<Story name="Connected" args={{ connected: true }} template={column} />
<Story
	name="First note written"
	args={{ connected: true, firstNote: 'Projetos/Restaurante/Decisões.md' }}
	template={column}
	play={async ({ canvas }) => {
		await expect(canvas.getByRole('link', { name: m.onboarding_open_note() })).toBeVisible();
	}}
/>
<Story
	name="All done"
	args={{ connected: true, firstNote: 'Projetos/Restaurante/Decisões.md', activated: true }}
	template={column}
/>
<Story name="English" template={column} globals={{ locale: 'en' }} />
