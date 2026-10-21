<script lang="ts">
	// A table that may scroll sideways on a narrow screen: a named region that takes focus, so the
	// keyboard can scroll it too (WCAG 2.1.1).
	import type { Snippet } from 'svelte';

	let {
		label,
		children,
		class: cls = ''
	}: { label: string; children: Snippet; class?: string } = $props();
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div class="table-wrap {cls}" role="region" aria-label={label} tabindex="0">
	{@render children()}
</div>
