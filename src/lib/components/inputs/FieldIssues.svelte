<script lang="ts">
	import type { Issue } from '#lib/engine/index.js';

	let { issues, id }: { issues: Issue[]; id?: string } = $props();
</script>

{#if issues.length}
	<ul {id} class="mt-1 space-y-0.5 text-xs">
		{#each issues as issue (issue.code)}
			<li class={issue.severity === 'error' ? 'text-danger' : 'text-warn'}>{issue.message}</li>
		{/each}
	</ul>
{/if}
