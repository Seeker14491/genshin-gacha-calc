<script lang="ts">
	import { resolve } from '$app/paths';

	const REPO_URL = 'https://github.com/Seeker14491/genshin-gacha-calc';
</script>

<footer class="mt-10 border-t border-line pt-4 text-xs text-muted">
	<p>
		<a class="link" href={resolve('/methodology')}>How the odds are computed</a>
	</p>
	<p class="mt-1">
		Source is on <a class="link" href={REPO_URL} rel="external noopener">GitHub</a> where you can
		<a class="link" href="{REPO_URL}/issues" rel="external noopener">
			report issues or request features
		</a>.
	</p>
	<p class="mt-1">
		A fan-made calculator, not affiliated with or endorsed by HoYoverse. Genshin Impact is a
		trademark of HoYoverse.
	</p>
</footer>
