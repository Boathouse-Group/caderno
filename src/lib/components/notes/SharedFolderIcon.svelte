<script lang="ts">
	import type { ClassValue } from 'svelte/elements';
	import Folder from '@lucide/svelte/icons/folder';
	import { m } from '#lib/paraglide/messages.js';
	import type { SharedKind } from '#lib/notes/shared-folder.ts';

	interface Props {
		kind: SharedKind;
		/** Hidden from screen readers, where the text beside it already says whose folder it is. */
		decorative?: boolean;
		/** The size and colour of the folder icon of the same list. */
		class?: ClassValue;
	}

	let { kind, decorative = false, class: className }: Props = $props();

	const name = $derived(
		decorative
			? { 'aria-hidden': true as const }
			: {
					role: 'img',
					'aria-label': kind === 'team' ? m.team_space_icon() : m.notes_shared_note()
				}
	);
</script>

<!-- The icon of a folder shared with the person and of the team space: three joined nodes in the folder. -->
<Folder {...name} class={className} data-testid="shared-folder-icon">
	<!-- Centred at (12, 13), the nodes reach from y 8.75 to 17.25 with their strokes: 1.75 units from
	the folder's top line and from its bottom line. -->
	<g transform="translate(12 13) scale(0.47) translate(-10 -10.5)" stroke-width="1.5">
		<path d="M5.5 10.5L15 5M5.5 10.5L15 16" fill="none" />
		<circle cx="15" cy="5" r="2.8" class="fill-sky" />
		<circle cx="5.5" cy="10.5" r="2.8" class="fill-sky" />
		<circle cx="15" cy="16" r="2.8" class="fill-sky" />
	</g>
</Folder>
