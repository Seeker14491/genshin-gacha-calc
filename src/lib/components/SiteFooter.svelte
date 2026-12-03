<script lang="ts">
	import { resolve } from '$app/paths';
	import { MODEL_VERSION } from '#lib/engine/index.js';

	const REPO_URL = 'https://github.com/Seeker14491/genshin-gacha-calc';
</script>

<footer class="mt-10 border-t border-line pt-4 text-xs text-muted">
	<p>
		Model {MODEL_VERSION} ·
		<a class="link" href={resolve('/methodology')}>How the odds are computed</a>
	</p>
	<p class="mt-1">
		This calculator is on <a class="link" href={REPO_URL} rel="external noopener">GitHub</a>. You're
		welcome to
		<a class="link" href="{REPO_URL}/issues" rel="external noopener">
			report issues or request features
		</a> there.
	</p>
	<p class="mt-1">
		A fan-made calculator, not affiliated with or endorsed by HoYoverse. Genshin Impact is a
		trademark of HoYoverse. Your plan stays in this browser; nothing is sent anywhere.
	</p>
</footer>
