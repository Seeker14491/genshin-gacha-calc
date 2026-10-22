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
	await expect(results(page)).toContainText(
		'Assumes: Keep the Fate Point toward Splendor; if no 5★ by pity 62, give it up and chart Uraku (best at this budget).'
	);

	// The recommendation follows the budget…
	await pulls(page).fill('137');
	await expect(control.getByLabel('Switch pity')).toHaveValue('6');
	// …until the player picks; the pick survives budget changes and reloads.
	await control.getByRole('radio', { name: 'Never' }).check();
	await pulls(page).fill('193');
	await expect(control.getByRole('radio', { name: 'Never' })).toBeChecked();
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('83.24%');
	await expect(results(page)).toContainText(
		'Assumes: Keep the Fate Point toward Splendor (your choice). The recommended choice gives 84.82% for both weapons.'
	);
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

// -- Charts (phase 4) -----------------------------------------------------------------------------

const curves = (page: Page) => page.getByRole('figure', { name: /^Chance of reaching/ });
const heading = (page: Page) => results(page).getByRole('heading', { level: 2 });

/** The default character, aiming for C1. */
async function twoCopies(page: Page, budget: number) {
	await open(page);
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C1');
	await pulls(page).fill(String(budget));
	await expect(row(page, 'Character 1 C1')).toBeVisible();
}

test('dragging the budget line previews, and commits on release', async ({ page }) => {
	await open(page);
	await pulls(page).fill('150');
	const handle = curves(page).getByRole('slider', { name: 'Budget in pulls' });
	await expect(handle).toHaveText('150');
	await expect(curves(page).locator('svg path').first()).toBeVisible();

	await handle.scrollIntoViewIfNeeded();
	const b = (await handle.boundingBox())!;
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.down();
	await page.mouse.move(b.x + b.width / 2 + 120, b.y + b.height / 2, { steps: 6 });
	await expect(heading(page)).toContainText('(previewing)');
	await expect(pulls(page)).toHaveValue('150');
	await page.mouse.up();
	await expect(heading(page)).not.toContainText('previewing');
	const committed = Number(await pulls(page).inputValue());
	expect(committed).toBeGreaterThan(150);
	await expect(heading(page)).toHaveText(`At your budget: ${committed} pulls`);
	await expect(handle).toHaveText(String(committed));

	await handle.focus();
	await page.keyboard.press('PageUp');
	await expect(pulls(page)).toHaveValue(String(committed + 10));
	await page.keyboard.press('ArrowLeft');
	await expect(pulls(page)).toHaveValue(String(committed + 9));
});

test('dragging the budget line keeps the range until release', async ({ page }) => {
	await open(page);
	await pulls(page).fill('150');
	const fig = curves(page);
	const handle = fig.getByRole('slider', { name: 'Budget in pulls' });
	const plot = fig.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	await expect(handle).toHaveText('150');
	const xmax = Number(await plot.getAttribute('aria-valuemax'));

	// Past the right edge, in steps: the budget stops at the end of the range instead of chasing it.
	await handle.scrollIntoViewIfNeeded();
	const b = (await handle.boundingBox())!;
	const area = (await plot.boundingBox())!;
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.down();
	await page.mouse.move(area.x + area.width + 200, b.y + b.height / 2, { steps: 12 });
	await expect(handle).toHaveText(String(xmax));
	await expect(plot).toHaveAttribute('aria-valuemax', String(xmax));
	await page.mouse.up();
	await expect(pulls(page)).toHaveValue(String(xmax));
});

test('the curves switch view and range, hide series, and read out by keyboard', async ({
	page
}) => {
	await twoCopies(page, 100);
	const fig = curves(page);
	await fig.getByText('Per pull').click();
	await expect(fig.getByRole('heading')).toHaveText('Chance of reaching it on exactly this pull');
	await fig.getByText('Cumulative').click();
	await expect(fig.getByRole('heading')).toHaveText('Chance of reaching each milestone');

	const plot = fig.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	await fig.getByText('Full range').click();
	await expect(plot).toHaveAttribute('aria-valuemax', '360');

	// The legend hides series, but never the last one shown.
	const c0 = fig.getByRole('button', { name: 'Character 1 C0' });
	const c1 = fig.getByRole('button', { name: 'Character 1 C1' });
	await c0.click();
	await expect(c0).toHaveAttribute('aria-pressed', 'false');
	await c1.click();
	await expect(c1).toHaveAttribute('aria-pressed', 'true');
	await c0.click();
	await expect(c0).toHaveAttribute('aria-pressed', 'true');

	// Removing the only milestone shown shows the hidden one, and it stays shown.
	const paths = fig.locator('svg g.series path');
	await c0.click();
	await expect(paths).toHaveCount(1);
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C0');
	await expect(c0).toBeHidden(); // one milestone: no legend
	await expect(paths).toHaveCount(1);
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C1');
	await expect(c0).toHaveAttribute('aria-pressed', 'true');
	await expect(paths).toHaveCount(2);

	// Removing a hidden milestone keeps the others as they were.
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C2');
	const c2 = fig.getByRole('button', { name: 'Character 1 C2' });
	await c0.click();
	await c2.click();
	await expect(paths).toHaveCount(1);
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C1');
	await expect(c2).toBeHidden(); // the new result is in
	await expect(c0).toHaveAttribute('aria-pressed', 'false');
	await expect(c1).toHaveAttribute('aria-pressed', 'true');
	await expect(paths).toHaveCount(1);
	await c0.click();

	// Arrow keys read the curves from the budget onwards.
	await plot.focus();
	await page.keyboard.press('ArrowRight');
	await expect(plot).toHaveAttribute('aria-valuenow', '101');
	await expect(plot).toHaveAttribute('aria-valuetext', /^101 pulls: Character 1 C0 [\d.]+%/);
});

test('pulls needed and the table agree; the table sorts and copies', async ({ page, context }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	await twoCopies(page, 100);
	await page.getByRole('group', { name: 'Confidence' }).getByText('50%').click();
	const needed = page.getByRole('list', { name: 'Pulls for 50% confidence' });
	const neededC0 = (await needed.getByRole('listitem').first().locator('strong').textContent())!;

	const table = page.getByRole('region', { name: 'All milestones' });
	const c0 = table.getByRole('row', { name: /^Character 1 C0/ }).getByRole('cell');
	await expect(table.getByRole('columnheader', { name: '50% by' })).toBeVisible();
	await expect(c0.nth(4)).toHaveText(neededC0);
	await expect(c0.nth(2)).toHaveText(neededC0); // 50% = median

	// Numeric columns sort high to low first.
	const guaranteed = table.getByRole('columnheader', { name: 'Guaranteed from' });
	await guaranteed.getByRole('button').click();
	await expect(guaranteed).toHaveAttribute('aria-sort', 'descending');
	await expect(table.getByRole('rowheader').first()).toHaveText('Character 1 C1');

	// Copy follows the sort.
	await table.getByRole('button', { name: 'Copy as text' }).click();
	await expect(table.getByText('Copied')).toBeVisible();
	const text = await page.evaluate(() => navigator.clipboard.readText());
	const lines = text.split('\n');
	expect(lines[0]).toBe(
		'Milestone\tAt 100 pulls\tPossible from\tMedian\tMean\t50% by\tGuaranteed from'
	);
	expect(lines.map((l) => l.split('\t')[0])).toEqual([
		'Milestone',
		'Character 1 C1',
		'Character 1 C0'
	]);

	await guaranteed.getByRole('button').click();
	await expect(guaranteed).toHaveAttribute('aria-sort', 'ascending');
	await expect(table.getByRole('rowheader').first()).toHaveText('Character 1 C0');
});

test('where you’ll end up adds up to 100%', async ({ page }) => {
	await twoCopies(page, 150);
	const fig = results(page).getByRole('figure', { name: /Where you.ll end up/ });
	const items = fig.getByRole('listitem');
	await expect(items).toHaveCount(3);
	await expect(items.first()).toContainText('No milestone yet');
	const values = await items.locator('strong').allTextContents();
	const sum = values.reduce((a, v) => a + Number(v.replace(/[^\d.]/g, '')), 0);
	expect(Math.abs(sum - 100)).toBeLessThanOrEqual(0.03);
	// The first two steps match the milestone rows: P(C0) = P(stop at C0) + P(C1).
	const pC0 = Number((await row(page, 'Character 1 C0').textContent())!.match(/([\d.]+)%/)![1]);
	expect(Math.abs(100 - Number(values[0].replace(/[^\d.]/g, '')) - pC0)).toBeLessThanOrEqual(0.01);
});

test('the phone budget bar previews while sliding and commits on release', async ({ page }) => {
	await open(page);
	const bar = page.getByRole('region', { name: 'Quick budget' });
	await expect(bar).toBeHidden(); // desktop: the chart's budget line does this
	await page.setViewportSize({ width: 390, height: 800 });
	await expect(bar).toBeVisible();
	const slider = bar.getByRole('slider', { name: 'Budget in pulls' });
	await slider.evaluate((el: HTMLInputElement) => {
		el.value = '150';
		el.dispatchEvent(new Event('input', { bubbles: true }));
	});
	await expect(heading(page)).toContainText('150 pulls (previewing)');
	await expect(pulls(page)).toHaveValue('100');
	await slider.evaluate((el: HTMLInputElement) =>
		el.dispatchEvent(new Event('change', { bubbles: true }))
	);
	await expect(pulls(page)).toHaveValue('150');
	await expect(heading(page)).toHaveText('At your budget: 150 pulls');
	await expect(bar).toContainText('150 pulls');

	// A currency budget can't be slid.
	await page.getByRole('tab', { name: 'From currency' }).click();
	await expect(bar.getByRole('slider')).toHaveCount(0);
	await expect(bar).toContainText('from your currency');
});

test('Starglitter mode counts refunds, in fates, and follows the slider', async ({ page }) => {
	await open(page);
	const chance = async () =>
		Number((await row(page, 'Character 1 C0').innerText()).match(/[\d.]+(?=%)/)![0]);
	await pulls(page).fill('70');
	await expect(results(page)).toContainText('70 pulls');
	const withoutSg = await chance();
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await expect(results(page).getByRole('heading')).toContainText('70 fates');
	await expect(page.getByRole('heading', { name: 'Fates needed' })).toBeVisible();
	await expect(page.getByText('Starglitter mode is approximate')).toBeVisible();
	await expect.poll(chance).toBeGreaterThan(withoutSg);
	const half = await chance();

	// Owning more at C6 refunds more, so every chance rises with the slider.
	const slider = page.getByRole('slider', { name: 'Other characters already at C6' });
	await slider.fill('0');
	await expect(
		page.getByText(/pays back about 3\.7% .* 4\.9% on the weapon banner/s)
	).toBeVisible();
	await expect.poll(chance).toBeLessThan(half);
	await slider.fill('1');
	await expect(
		page.getByText(/pays back about 10\.8% .* 7\.6% on the weapon banner/s)
	).toBeVisible();
	await expect.poll(chance).toBeGreaterThan(half);

	// Guaranteed uses the least Starglitter the pulls could give.
	await slider.fill('0.5');
	const fates = page.getByRole('spinbutton', { name: 'Total fates' });
	await fates.fill('178');
	await expect(row(page, 'Character 1 C0')).toContainText('Guaranteed');
	await fates.fill('177');
	await expect(row(page, 'Character 1 C0')).not.toContainText('Guaranteed');
	await expect(row(page, 'Character 1 C0')).toContainText('99.99');
});
