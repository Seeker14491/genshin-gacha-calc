import type { Page } from '@playwright/test';

export function showInputs(page: Page, name: 'Objectives' | 'Starting state' | 'Budget') {
	const tabs = page.getByRole('tablist', { name: 'Plan inputs' });
	return tabs.getByRole('tab', { name, exact: true }).click();
}
