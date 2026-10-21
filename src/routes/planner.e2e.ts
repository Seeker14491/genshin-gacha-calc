import { expect, test, type Page } from '@playwright/test';

const pulls = (page: Page) => page.getByRole('spinbutton', { name: 'Total pulls' });
const results = (page: Page) => page.getByRole('region', { name: /At your budget/ });
const row = (page: Page, label: string) =>
	results(page).getByRole('row', { name: new RegExp(`^${label}\\b`) });

async function open(page: Page) {
	await page.goto('/');
	await expect(results(page)).toBeVisible();
}

/** Replace the plan with one weapon objective: A×1 + B×1, 1 Fate Point toward A. */
async function weaponPlan(page: Page, budget: number) {
	await page.getByRole('button', { name: /^Remove / }).click();
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('textbox', { name: 'Weapon', exact: true }).fill('Splendor');
	await page
		.getByRole('switch', { name: 'Also want the other featured weapon' })
		.check({ force: true });
	await page.getByRole('textbox', { name: 'Other featured weapon', exact: true }).fill('Uraku');
	await page.getByRole('group', { name: 'Fate Points' }).getByText('1').click();
	await pulls(page).fill(String(budget));
}

test('the default plan computes, with exact Guaranteed flags', async ({ page }) => {
	await open(page);
	await expect(row(page, 'Character 1 C0')).toContainText('%');
	await pulls(page).fill('180');
	await expect(row(page, 'Character 1 C0')).toContainText('100%');
	await expect(row(page, 'Character 1 C0')).toContainText('Guaranteed');
	await pulls(page).fill('179');
	await expect(row(page, 'Character 1 C0')).toContainText('> 99.99%');
	await expect(row(page, 'Character 1 C0')).not.toContainText('Guaranteed');
});

test('two-weapon objective: the Fate Point timing control follows the budget', async ({ page }) => {
	await open(page);
	await weaponPlan(page, 193);
	const control = page.getByRole('group', { name: 'Give up the Fate Point toward Splendor' });
	await expect(control.getByLabel('Switch pity')).toHaveValue('62');
	await expect(control.locator('label', { hasText: 'If no 5★ by pity' })).toContainText('84.82%');
	await expect(control.locator('label', { hasText: 'If no 5★ by pity' })).toContainText(
		'Recommended for your budget'
	);
	await expect(control.locator('label', { hasText: 'Never' })).toContainText('83.24%');
	await expect(control.locator('label', { hasText: 'Now' })).toContainText('83.53%');
	await expect(control).toContainText('at least ~131 pulls remain');
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('84.82%');

	// The recommendation follows the budget…
	await pulls(page).fill('137');
	await expect(control.getByLabel('Switch pity')).toHaveValue('6');
	// …until the player picks; the pick survives budget changes and reloads.
	await control.getByRole('radio', { name: 'Never' }).check();
	await pulls(page).fill('193');
	await expect(control.getByRole('radio', { name: 'Never' })).toBeChecked();
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('83.24%');
	await page.reload();
	await expect(control.getByRole('radio', { name: 'Never' })).toBeChecked();
	await control.getByRole('button', { name: 'Use recommendation' }).click();
	await expect(control.getByLabel('Switch pity')).toHaveValue('62');
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('84.82%');
});

test('invalid inputs are flagged and block the results', async ({ page }) => {
	await open(page);
	const pity = page.getByRole('spinbutton', { name: 'Pity' }).first();
	await pity.fill('95');
	await expect(pity).toHaveAttribute('aria-invalid', 'true');
	await expect(
		page.getByText('Character pity must be a whole number from 0 to 89.').first()
	).toBeVisible();
	await expect(results(page).getByRole('alert')).toContainText('Fix the highlighted inputs');
	await pity.fill('20');
	await expect(results(page).getByRole('alert')).toHaveCount(0);

	// Guaranteed with counter 0 is blocked: the counter moves to 1.
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await counter.getByText('0', { exact: true }).click();
	await page
		.getByRole('switch', { name: 'Next 5★ guaranteed featured' })
		.first()
		.check({ force: true });
	await expect(counter.getByRole('radio', { name: '1' })).toBeChecked();
	await expect(counter.getByRole('radio', { name: '0' })).toBeDisabled();
});

test('the plan autosaves and survives a reload', async ({ page }) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Furina');
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C2');
	await pulls(page).fill('250');
	await expect(row(page, 'Furina C2')).toBeVisible();
	await page.waitForTimeout(400); // autosave debounce
	await page.reload();
	await expect(page.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue('Furina');
	await expect(pulls(page)).toHaveValue('250');
	await expect(row(page, 'Furina C2')).toBeVisible();
});

test('share links round-trip, and restore the reader’s own plan on request', async ({
	page,
	browser
}) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Mavuika');
	await pulls(page).fill('120');
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	expect(link).toMatch(/#p=[\w-]+$/);

	// A fresh visitor sees the shared plan; the hash is cleared afterwards.
	const fresh = await browser.newPage();
	await fresh.goto(link);
	await expect(fresh.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue(
		'Mavuika'
	);
	await expect(pulls(fresh)).toHaveValue('120');
	await expect(fresh).toHaveURL(/\/$/);
	await expect(fresh.getByText('You opened a shared plan')).toHaveCount(0);

	// A visitor with a different plan of their own can go back to it.
	await fresh.getByRole('textbox', { name: 'Character', exact: true }).fill('Neuvillette');
	await fresh.waitForTimeout(400);
	await fresh.goto(link);
	await expect(fresh.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue(
		'Mavuika'
	);
	await fresh.getByRole('button', { name: 'Restore my plan' }).click();
	await expect(fresh.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue(
		'Neuvillette'
	);
	await fresh.close();
});

test('objectives reorder with the buttons and by dragging', async ({ page }) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('First');
	await page.getByRole('button', { name: '+ Character' }).click();
	await page.getByRole('textbox', { name: 'Character', exact: true }).nth(1).fill('Second');
	const titles = () =>
		page.locator('[data-objective]').evaluateAll((els) =>
			els.map((e) =>
				e
					.querySelector('.truncate')
					?.textContent?.replace(/^Objective \d+: /, '')
					.trim()
			)
		);
	await expect.poll(titles).toEqual(['First Character Event', 'Second Character Event']);
	await page.getByRole('button', { name: 'Move Second up' }).click();
	await expect.poll(titles).toEqual(['Second Character Event', 'First Character Event']);
	await expect(page.getByRole('button', { name: 'Move Second down' })).toBeFocused();

	// Measure only once the reorder animation has finished.
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const handle = page.getByRole('button', { name: 'Drag to reorder First' });
	const target = page.locator('[data-objective]').first();
	const h = (await handle.boundingBox())!;
	const t = (await target.boundingBox())!;
	await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
	await page.mouse.down();
	await page.mouse.move(h.x + h.width / 2, t.y + 5, { steps: 8 });
	await page.mouse.up();
	await expect.poll(titles).toEqual(['First Character Event', 'Second Character Event']);
});

test('budget from currency', async ({ page }) => {
	await open(page);
	await page.getByRole('tab', { name: 'From currency' }).click();
	await page.getByRole('spinbutton', { name: 'Intertwined Fates' }).fill('12');
	await page.getByRole('spinbutton', { name: 'Primogems' }).fill('3000');
	await page.getByRole('spinbutton', { name: 'Genesis Crystals' }).fill('295');
	await page.getByRole('spinbutton', { name: 'Masterless Starglitter' }).fill('23');
	await expect(page.getByText('95 Primogems left (65 short of the next pull)')).toBeVisible();
	await expect(results(page).getByRole('heading')).toHaveText('At your budget: 36 pulls');
	await page.getByRole('checkbox', { name: 'Include' }).first().uncheck();
	await expect(results(page).getByRole('heading')).toHaveText('At your budget: 24 pulls');
});

test('the counter helper replays 5★ history into the starting state', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: 'Find my counter' }).click();
	const dialog = page.getByRole('dialog', { name: 'Find my Radiance counter' });
	for (const r of ['Lost 50/50', 'Guaranteed', 'Lost 50/50']) {
		await dialog.getByRole('button', { name: `+ ${r}` }).click();
	}
	await expect(dialog).toContainText('Counter 3, next 5★ guaranteed featured');
	await dialog.getByRole('button', { name: 'Use counter 3' }).click();
	await expect(dialog).toBeHidden();
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await expect(counter.getByRole('radio', { name: '3' })).toBeChecked();
	await expect(
		page.getByRole('switch', { name: 'Next 5★ guaranteed featured' }).first()
	).toBeChecked();
	// The history is kept for next time.
	await page.getByRole('button', { name: 'Find my counter' }).click();
	await expect(dialog.getByRole('listitem')).toHaveCount(3);
});

test('the counter-2 setting shows when custom and resets', async ({ page }) => {
	await open(page);
	await page.getByText('Advanced').click();
	await expect(page.getByText('→ long-run featured rate 55.00%')).toBeVisible();
	const field = page.getByRole('spinbutton', { name: '50/50 win chance at Radiance counter 2' });
	await field.fill('60');
	await expect(page.getByText('Custom Radiance: 60.00% at counter 2')).toBeVisible();
	await page.getByRole('button', { name: /^Reset to default/ }).click();
	await expect(page.getByText(/Custom Radiance:/)).toHaveCount(0);
	await expect(field).toHaveValue('54.49');
});

test('phone width has no horizontal scroll', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await open(page);
	await weaponPlan(page, 193);
	await page.getByRole('tab', { name: 'From currency' }).click();
	const overflow = await page.evaluate(
		() => document.documentElement.scrollWidth - document.documentElement.clientWidth
	);
	expect(overflow).toBe(0);
});
