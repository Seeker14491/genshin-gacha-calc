import type { Page } from '@playwright/test';

export function showInputs(page: Page, name: 'Objectives' | 'Starting state' | 'Budget') {
	return page.getByRole('tab', { name, exact: true }).click();
}
