<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue, HTMLAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLAttributes<HTMLElement>, 'class' | 'children'> {
		as?: 'div' | 'section' | 'article' | 'li' | 'aside';
		/**
		 * `surface` is white. `navy` is the highlighted card, with white text: secondary text is
		 * `text-on-navy-soft`, check marks and its button are sun, and the focus ring turns white.
		 * `selection` marks the active or current card.
		 */
		tone?: 'surface' | 'navy' | 'selection';
		/** The soft card shadow, or none for a card inside another surface. */
		shadow?: 'card' | 'none';
		padding?: 'sm' | 'md' | 'lg';
		class?: ClassValue;
		children: Snippet;
	}

	let {
		as = 'div',
		tone = 'surface',
		shadow = 'card',
		padding = 'md',
		class: className,
		children,
		...rest
	}: Props = $props();
</script>

<svelte:element
	this={as}
	class={[
		'rounded-card border',
		tone === 'surface' && 'border-line bg-surface text-ink',
		tone === 'navy' && 'border-navy bg-navy text-paper [--focus-ring:2px_solid_var(--color-paper)]',
		tone === 'selection' && 'border-line bg-selection text-ink',
		shadow === 'card' && 'shadow-card',
		padding === 'sm' && 'p-5',
		padding === 'md' && 'p-6 sm:p-8',
		padding === 'lg' && 'p-8 sm:p-12',
		className
	]}
	{...rest}
>
	{@render children()}
</svelte:element>
