<script lang="ts">
	import { PUBLIC_APP_NAME } from '$app/env/public';
	import NoteHtml from '#lib/components/notes/NoteHtml.svelte';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
</script>

<svelte:head>
	<title>{data.title} · {PUBLIC_APP_NAME}</title>
</svelte:head>

<article class="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-14 sm:px-8">
	<h1 class="text-4xl sm:text-5xl">{data.title}</h1>
	<!-- Rendered on the server from the markdown in src/lib/content/legal and sanitised. -->
	<NoteHtml html={data.html} kind="page" />
</article>
