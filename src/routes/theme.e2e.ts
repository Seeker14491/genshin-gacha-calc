// The theme switch (light, dark or the system's scheme) and the selected segment's contrast.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { showInputs } from './inputTabs';

const LIGHT_PAGE = 'oklch(0.985 0.003 85)';
const DARK_PAGE = 'oklch(0.17 0.006 85)';

const theme = (page: Page) => page.getByRole('group', { name: 'Theme' });
const pageColor = (page: Page) =>
	page.evaluate(() => getComputedStyle(document.body).backgroundColor);

test.use({ colorScheme: 'light' });

test('a chosen theme overrides the system, lasts across reloads and pages, and can be undone', async ({
	page
}) => {
	await page.goto('/');
	await expect(theme(page).getByRole('radio', { name: 'System' })).toBeChecked();
	expect(await pageColor(page)).toBe(LIGHT_PAGE);

	await theme(page).getByTitle('Dark theme').click();
	expect(await pageColor(page)).toBe(DARK_PAGE);
	await page.reload();
	await expect(theme(page).getByRole('radio', { name: 'Dark' })).toBeChecked();
	expect(await pageColor(page)).toBe(DARK_PAGE);

	await page.goto('/methodology');
	await expect(theme(page).getByRole('radio', { name: 'Dark' })).toBeChecked();
	expect(await pageColor(page)).toBe(DARK_PAGE);

	// Light holds against a dark system; System follows it again and forgets the choice.
	await page.emulateMedia({ colorScheme: 'dark' });
	await theme(page).getByTitle('Light theme').click();
	expect(await pageColor(page)).toBe(LIGHT_PAGE);
	await theme(page)
		.getByTitle(/system/)
		.click();
	expect(await pageColor(page)).toBe(DARK_PAGE);
	await page.reload();
	await expect(theme(page).getByRole('radio', { name: 'System' })).toBeChecked();
	expect(await page.evaluate(() => localStorage.getItem('genshin-gacha-calc:theme'))).toBeNull();
});

/** WCAG contrast between an element's background and its parent's, via a canvas to get sRGB. */
function contrastWithTrack(segment: Locator) {
	return segment.evaluate((el) => {
		const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
		const luminance = (color: string) => {
			ctx.clearRect(0, 0, 1, 1);
			ctx.fillStyle = color;
			ctx.fillRect(0, 0, 1, 1);
			const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map((v) => {
				const c = v / 255;
				return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
			});
			return 0.2126 * r + 0.7152 * g + 0.0722 * b;
		};
		const [a, b] = [el, el.parentElement!]
			.map((e) => luminance(getComputedStyle(e).backgroundColor))
			.sort((p, q) => q - p);
		return (a + 0.05) / (b + 0.05);
	});
}

test('in the dark theme the selected segment and tab stand out from their track', async ({
	page
}) => {
	await page.goto('/');
	await theme(page).getByTitle('Dark theme').click();
	await showInputs(page, 'Starting state');
	const segment = page
		.getByRole('group', { name: 'Capturing Radiance counter' })
		.locator('label:has(input:checked)');
	expect(await contrastWithTrack(segment)).toBeGreaterThanOrEqual(3);
	await showInputs(page, 'Budget');
	for (const name of ['Budget', 'Total pulls']) {
		const tab = page.getByRole('tab', { name, selected: true });
		expect(await contrastWithTrack(tab)).toBeGreaterThanOrEqual(3);
	}
});
