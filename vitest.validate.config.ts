// `npm run validate`: the engine against the Monte Carlo reference simulator (PLAN.md §6).
import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['src/**/*.validate.ts'],
		environment: 'node',
		testTimeout: 0,
		reporters: ['verbose']
	}
});
