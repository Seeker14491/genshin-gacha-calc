<script lang="ts">
	import { resolve } from '$app/paths';
	import { MODEL_VERSION } from '#lib/engine/index.js';
</script>

<footer class="mt-10 border-t border-line pt-4 text-xs text-muted">
	<p>
		Model {MODEL_VERSION} ·
		<a class="link" href={resolve('/methodology')}>How the odds are computed</a>
	</p>
	<p class="mt-1">
		A fan-made calculator, not affiliated with or endorsed by HoYoverse. Genshin Impact is a
		trademark of HoYoverse. Your plan stays in this browser; nothing is sent anywhere.
	</p>
</footer>
