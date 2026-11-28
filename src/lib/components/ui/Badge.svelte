<script lang="ts">
	import type { Snippet } from 'svelte';
	import type { ClassValue, HTMLAttributes } from 'svelte/elements';

	interface Props extends Omit<HTMLAttributes<HTMLSpanElement>, 'class' | 'children'> {
		/**
		 * `sun` for tags and chips (#tags, "New"), `navy` for the stronger of two states (write
		 * access, admin), `outline` for a quiet label, `danger` for a problem.
		 */
		tone?: 'sun' | 'navy' | 'outline' | 'danger';
		class?: ClassValue;
		children: Snippet;
	}

	let { tone = 'sun', class: className, children, ...rest }: Props = $props();
</script>

<span
	class={[
		'inline-flex items-center gap-1.5 rounded-tag border px-2 py-0.5 text-sm leading-5 font-semibold',
		tone === 'sun' && 'border-sun bg-sun text-ink',
		tone === 'navy' && 'border-navy bg-navy text-paper',
		tone === 'outline' && 'border-line-strong bg-surface text-ink',
		tone === 'danger' && 'border-danger bg-surface text-danger',
		className
	]}
	{...rest}
>
	{@render children()}
</span>
