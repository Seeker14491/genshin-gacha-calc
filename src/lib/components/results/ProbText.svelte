<script lang="ts">
	import { formatProb, type Precision, type Prob } from '#lib/engine/index.js';

	let {
		prob,
		precision,
		support,
		badges = true
	}: {
		prob: Prob;
		precision: Precision;
		support?: { possibleFrom: number; guaranteedFrom: number };
		badges?: boolean;
	} = $props();

	const f = $derived(formatProb(prob, precision, support));
</script>

<span class="whitespace-nowrap tabular-nums" title={f.detail ?? undefined}>{f.text}</span>
{#if badges && f.badge}
	<span
		class="ml-1 rounded px-1.5 py-0.5 text-[0.7rem] font-semibold tracking-wide uppercase {f.badge ===
		'guaranteed'
			? 'bg-accent-soft text-accent-ink'
			: 'bg-sunken text-muted'}">{f.badge === 'guaranteed' ? 'Guaranteed' : 'Impossible'}</span
	>
{/if}
