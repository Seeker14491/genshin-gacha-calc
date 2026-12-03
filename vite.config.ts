import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		tailwindcss(),
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Static hosts serve 404.html for unknown paths; it renders src/routes/+error.svelte.
			adapter: adapter({ fallback: '404.html' })
		})
	],
	server: {
		// `localhost` binds only [::1] under WSL, which mirrored networking doesn't forward to
		// Windows. IPv4 loopback is forwarded and stays off the LAN. `vite preview` inherits it.
		host: '127.0.0.1'
	},
	test: {
		expect: { requireAssertions: true },
		projects: [
			{
				extends: './vite.config.ts',
				test: {
					name: 'server',
					environment: 'node',
					// The pull-by-pull walks take seconds, and 2-3 times as long on GitHub's runners.
					testTimeout: 60_000,
					include: ['src/**/*.{test,spec}.{js,ts}'],
					exclude: ['src/**/*.svelte.{test,spec}.{js,ts}']
				}
			}
		]
	}
});
