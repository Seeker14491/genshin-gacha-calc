import { expect, test } from '@playwright/test';

const name = (page: import('@playwright/test').Page) =>
	page.getByRole('textbox', { name: 'Character', exact: true });

test('a share link cut short keeps the plan and says so', async ({ page }) => {
	await page.goto('/');
	await name(page).fill('Mine');
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	await page.waitForTimeout(400); // autosave debounce

	await page.goto(link.slice(0, -9));
	await expect(page.getByRole('status').filter({ hasText: "couldn't be read" })).toBeVisible();
	await expect(name(page)).toHaveValue('Mine');
	await expect(page).toHaveURL(/\/$/);
	await page.getByRole('button', { name: 'Dismiss' }).click();
	await expect(page.getByText("couldn't be read")).toHaveCount(0);
});

test('blocked storage is reported, and the planner still works', async ({ page }) => {
	await page.addInitScript(() => {
		Storage.prototype.setItem = () => {
			throw new DOMException('Blocked', 'SecurityError');
		};
	});
	await page.goto('/');
	await expect(
		page.getByRole('status').filter({ hasText: "isn't keeping your plan" })
	).toBeVisible();
	await expect(
		page
			.getByRole('region', { name: /At your budget/ })
			.getByRole('row')
			.first()
	).toBeVisible();
});

test('unknown pages show a not-found page with a way back', async ({ page }) => {
	await page.goto('/no-such-page');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('Page not found');
	await page.getByRole('link', { name: 'Go to the planner' }).click();
	await expect(page.getByRole('region', { name: /At your budget/ })).toBeVisible();
});
