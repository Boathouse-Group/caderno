<!-- A folder's path, with the one it had before a rename or a move: "old → new". -->
<script lang="ts">
	import { m } from '#lib/paraglide/messages.js';

	let { from, to }: { from: string | null; to: string } = $props();
</script>

<span class="min-w-0 break-words">
	{#if from !== null}
		{from}
		<span aria-hidden="true">→</span><span class="sr-only">{m.path_change_to()}</span>
	{/if}
	{to}
</span>
