import { defineConfig } from '@playwright/test';

export default defineConfig({
	webServer: { command: 'npm run build && npm run preview', port: 4173 },
	// Only this checkout's specs, not those of worktrees under .claude/.
	testDir: 'src',
	testMatch: '**/*.e2e.{ts,js}'
});
