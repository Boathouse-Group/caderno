<script module lang="ts">
	import preview from '#storybook/preview.ts';
	import { text } from '#storybook/snippets.ts';
	import { m } from '#lib/paraglide/messages.js';
	import Badge from './Badge.svelte';

	const { Story } = preview.meta({
		component: Badge,
		args: { tone: 'sun', children: text('#receitas') }
	});
</script>

<Story name="Sun" />
<Story name="Navy" args={{ tone: 'navy', children: text(m.sharing_access_write) }} />
<Story name="Outline" args={{ tone: 'outline', children: text(m.instance_pinned) }} />
<Story name="Danger" args={{ tone: 'danger', children: text(m.activity_revoked) }} />
<Story
	name="English"
	args={{ tone: 'outline', children: text(m.instance_pinned) }}
	globals={{ locale: 'en' }}
/>
<Story
	name="Long text"
	args={{
		tone: 'outline',
		class: 'max-w-48 break-all',
		children: text('#uma-etiqueta-muito-comprida-que-nao-cabe-numa-linha-curta')
	}}
/>
