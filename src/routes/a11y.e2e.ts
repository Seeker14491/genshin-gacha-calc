// Accessibility checks (phase 6): axe-core on every page and the main planner states, in both
// color schemes. WCAG 2.2 A and AA rules.
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { showInputs } from './inputTabs';

async function axe(page: Page) {
	const { violations } = await new AxeBuilder({ page })
		.withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'])
		.analyze();
	return violations.map((v) => ({
		id: v.id,
		impact: v.impact,
		help: v.help,
		nodes: v.nodes.slice(0, 5).map((n) => `${n.target.join(' ')} :: ${n.failureSummary}`)
	}));
}

const results = (page: Page) => page.getByRole('region', { name: /^At / });

/** Waits for the latest result (the previous one is dimmed while a newer one computes). */
async function settled(page: Page) {
	await expect(results(page).getByRole('row').first()).toBeVisible();
	await expect(page.locator('[aria-busy="true"]')).toHaveCount(0);
	// The opacity transition outlasts the worker. Measure contrast after the panel has faded back in.
	await expect(page.locator('#results-panel')).toHaveCSS('opacity', '1');
}

for (const colorScheme of ['light', 'dark'] as const) {
	test.describe(`${colorScheme} scheme`, () => {
		test.use({ colorScheme });

		test('planner: default plan', async ({ page }) => {
			await page.goto('/');
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: an outcome pointed at, which fades the others', async ({ page }) => {
			await page.goto('/');
			await settled(page);
			const bar = page.getByRole('figure', { name: 'Furthest milestone reached' });
			await bar.getByRole('listitem').first().hover();
			await expect(bar.locator('.opacity-50')).not.toHaveCount(0);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: a milestone assumed reached, in pulls after it', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('combobox', { name: 'Target' }).first().selectOption({ label: 'C1' });
			await page.getByRole('button', { name: '+ Weapon' }).click();
			await settled(page);
			await results(page).getByRole('button', { name: 'Assume Character 1 C0 reached' }).click();
			await settled(page);
			expect(await axe(page)).toEqual([]);
			await results(page).getByText('Pulls after it', { exact: true }).click();
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: two-weapon plan, Starglitter, currency and settings open', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('button', { name: '+ Weapon' }).click();
			await page
				.getByRole('switch', { name: 'Also want the other featured weapon' })
				.check({ force: true });
			await page.getByRole('group', { name: 'Fate Points' }).getByText('1').click();
			await showInputs(page, 'Budget');
			await page.getByRole('tab', { name: 'From currency' }).click();
			await page.getByRole('switch', { name: 'Count Starglitter from these pulls' }).check({
				force: true
			});
			for (const d of await page.locator('details').all())
				await d.evaluate((e) => e.setAttribute('open', ''));
			await settled(page);
			expect(await axe(page)).toEqual([]);
			await showInputs(page, 'Objectives');
			await page.getByRole('combobox', { name: 'Featured 4★ 1' }).selectOption({ label: 'C2' });
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: budget cards, one from currency and one switched off', async ({ page }) => {
			await page.goto('/');
			await showInputs(page, 'Budget');
			await page.getByRole('button', { name: '+ Budget' }).click();
			await page.getByRole('button', { name: '+ Budget' }).click();
			const first = page.getByRole('group', { name: 'Budget 1' });
			await first.getByRole('tab', { name: 'From currency' }).click();
			await first.getByRole('spinbutton', { name: 'Primogems' }).fill('1700');
			await page.getByRole('group', { name: 'Budget 2' }).getByRole('switch').uncheck({
				force: true
			});
			const third = page.getByRole('group', { name: 'Budget 3' });
			await third.getByRole('tab', { name: 'From currency' }).click();
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: Chronicled objectives on both paths, in Starglitter mode', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('button', { name: '+ Chronicled' }).click();
			await page.getByRole('button', { name: '+ Chronicled' }).click();
			await page
				.getByRole('group', { name: 'Designated Items' })
				.last()
				.getByText('Weapons', { exact: true })
				.click();
			await page
				.getByRole('group', { name: 'Fate Points toward this item' })
				.getByText('1')
				.click();
			// The first card wants two items, the Fate Point toward the second.
			await page.getByRole('button', { name: '+ Another character from this wish' }).click();
			await page.getByRole('group', { name: 'Fate Points' }).getByText('1').click();
			await page.getByRole('combobox', { name: 'Toward' }).selectOption({ index: 1 });
			await page.getByText('How it designates').click();
			await showInputs(page, 'Budget');
			await page.getByRole('switch', { name: 'Count Starglitter from these pulls' }).check({
				force: true
			});
			await showInputs(page, 'Objectives');
			await expect(page.getByRole('spinbutton', { name: '4★ characters' })).toHaveCount(2);
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: tracked 4★s, with 4★ starts, a Chronicled list and the pools', async ({
			page
		}) => {
			await page.goto('/');
			await page.getByRole('button', { name: '+ Weapon' }).click();
			await page.getByRole('button', { name: '+ Chronicled' }).click();
			await page.getByRole('button', { name: '+ 4★' }).click();
			await page.getByRole('button', { name: '+ 4★' }).click();
			const fourStars = page.getByRole('region', { name: 'Also count a 4★' });
			await fourStars
				.getByRole('group', { name: 'Type of 4★ character 2' })
				.getByText('Weapon')
				.click();
			// A standard weapon is in every Chronicled Wish's list.
			await fourStars.getByRole('group', { name: 'Weapon pool' }).getByText('Standard').click();
			await expect(
				fourStars
					.getByRole('group', { name: '3. Character 3 · Chronicled Wish' })
					.last()
					.getByRole('radio', { name: 'In this wish' })
			).toBeChecked();
			await showInputs(page, 'Starting state');
			const known = page.getByRole('switch', { name: 'Enter my 4★ pity' });
			await expect(known).toHaveCount(3);
			for (let i = 0; i < 3; i++) await known.nth(i).check({ force: true });
			await settled(page);
			expect(await axe(page)).toEqual([]);
			for (const d of await page.locator('details').all())
				await d.evaluate((e) => e.setAttribute('open', ''));
			await showInputs(page, 'Objectives');
			await expect(page.getByRole('spinbutton', { name: '4★ weapons', exact: true })).toBeVisible();
			await settled(page);
			expect(await axe(page)).toEqual([]);
			// The 4★ tab: copy milestones in the panel, the curves (with their crosshair and tooltip
			// at a pull count), pulls needed and the table.
			await page.getByRole('tab', { name: '4★ copies' }).click();
			await expect(results(page).locator('[data-four-star] [data-milestone]')).toHaveCount(12);
			await settled(page);
			const chart = page.getByRole('figure', { name: 'Chance of reaching each 4★ milestone' });
			await chart.getByRole('slider', { name: 'Read the curves at a number of pulls' }).focus();
			await page.keyboard.press('End');
			await expect(chart.locator('svg path')).toHaveCount(12);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: two character cards on one phase, with a tracked 4★', async ({ page }) => {
			await page.goto('/');
			await page.getByRole('button', { name: '+ Character' }).click();
			await page.getByRole('button', { name: '+ Weapon' }).click();
			await page.getByRole('button', { name: '+ 4★' }).click();
			await page.getByRole('button', { name: 'Same phase: Character 1 and Character 2' }).click();
			await expect(page.getByText('Featured, as on card 1: the same phase')).toBeVisible();
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('planner: 4★ targets beside a 5★ and alone, the picker and the phase hint', async ({
			page
		}) => {
			await page.goto('/');
			await page.getByRole('button', { name: '+ Character' }).click();
			await page.getByRole('button', { name: '+ Chronicled' }).click();
			await page.getByRole('button', { name: '+ Also want a featured 4★' }).first().click();
			await page.getByRole('button', { name: 'Same phase: Character 1 and Character 2' }).click();
			await expect(page.getByRole('button', { name: 'Move it to card 2' })).toBeVisible();
			await page.getByRole('button', { name: '+ Also want a 4★ from its list' }).click();
			await page.getByRole('button', { name: 'New 4★ weapon' }).click();
			await page.getByRole('switch', { name: 'Only the 4★' }).last().check({ force: true });
			await page.getByRole('button', { name: '+ Another 4★ from its list' }).click();
			await expect(page.getByRole('group', { name: 'Which 4★?' })).toBeVisible();
			await settled(page);
			expect(await axe(page)).toEqual([]);
			await page.getByRole('tab', { name: '4★ copies' }).click();
			await settled(page);
			expect(await axe(page)).toEqual([]);
			await showInputs(page, 'Budget');
			await expect(
				page.getByRole('switch', { name: 'Count Starglitter from these pulls' })
			).toBeDisabled();
			expect(await axe(page)).toEqual([]);
		});

		test('planner: input errors', async ({ page }) => {
			await page.goto('/');
			await showInputs(page, 'Starting state');
			await page.getByRole('spinbutton', { name: 'Pity' }).first().fill('95');
			await expect(results(page).getByRole('alert')).toBeVisible();
			expect(await axe(page)).toEqual([]);
		});

		test('planner: counter helper dialog', async ({ page }) => {
			await page.goto('/');
			await showInputs(page, 'Starting state');
			await page.getByRole('button', { name: 'Calculate my counter' }).click();
			const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
			for (const r of ['Lost 50/50', 'Featured', 'Lost 50/50', 'Featured'])
				await dialog.getByRole('button', { name: r, exact: true }).click();
			await settled(page);
			expect(await axe(page)).toEqual([]);
			// Once the counter is settled, and with the question about 5.0.
			await dialog.getByRole('button', { name: 'Lost 50/50', exact: true }).click();
			await expect(dialog.getByText('Settled: counter 3', { exact: true })).toBeVisible();
			expect(await axe(page)).toEqual([]);
			await dialog.getByRole('button', { name: 'Clear' }).click();
			await dialog.getByRole('button', { name: 'none since 5.0' }).click();
			await expect(dialog.getByRole('group', { name: /before 5\.0/ })).toBeVisible();
			expect(await axe(page)).toEqual([]);
		});

		test('planner: advanced settings dialog', async ({ page }) => {
			await page.goto('/');
			await settled(page);
			await page.getByRole('button', { name: 'Advanced settings' }).click();
			const dialog = page.getByRole('dialog', { name: 'Advanced settings' });
			await dialog
				.getByRole('spinbutton', { name: '50/50 win chance at Radiance counter 2' })
				.fill('60');
			await expect(dialog.getByRole('button', { name: /^Reset to default/ })).toBeVisible();
			await settled(page);
			expect(await axe(page)).toEqual([]);
		});

		test('methodology page', async ({ page }) => {
			await page.goto('/methodology');
			for (const d of await page.locator('details').all())
				await d.evaluate((e) => e.setAttribute('open', ''));
			expect(await axe(page)).toEqual([]);
		});

		test('not-found page', async ({ page }) => {
			await page.goto('/no-such-page');
			await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
			expect(await axe(page)).toEqual([]);
		});
	});
}

test('planner at phone width', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/');
	await settled(page);
	expect(await axe(page)).toEqual([]);
});

test('planner at ultrawide width', async ({ page }) => {
	await page.setViewportSize({ width: 3440, height: 1300 });
	await page.goto('/');
	await settled(page);
	expect(await axe(page)).toEqual([]);
});

test('methodology at phone width', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto('/methodology');
	expect(await axe(page)).toEqual([]);
});

test('the skip link moves focus to the results', async ({ page }) => {
	await page.goto('/');
	await settled(page);
	await page.keyboard.press('Tab');
	const skip = page.getByRole('link', { name: 'Skip to the results' });
	await expect(skip).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.locator('#results')).toBeFocused();
	// The next Tab lands inside the results.
	await page.keyboard.press('Tab');
	expect(await page.evaluate(() => !!document.activeElement?.closest('#results'))).toBe(true);
});
