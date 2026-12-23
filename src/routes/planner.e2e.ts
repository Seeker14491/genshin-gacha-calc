import { expect, test, type Browser, type Locator, type Page } from '@playwright/test';
import { showInputs } from './inputTabs';

const pulls = (page: Page) => page.getByRole('spinbutton', { name: 'Total pulls' });
const results = (page: Page) => page.getByRole('region', { name: /^At / });
const row = (page: Page, label: string) =>
	results(page).getByRole('row', { name: new RegExp(`^${label}\\b`) });

async function open(page: Page) {
	await page.goto('/');
	await expect(results(page)).toBeVisible();
}

/** Opens the Advanced settings dialog from the header. */
/** Holds the page's timers (none fire) until `page.clock.resume()`. */
async function holdTimers(page: Page) {
	await page.clock.install();
	// Installed, the clock runs; it holds once paused, here a second on, where only timers already
	// set may be due.
	await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
}

async function openSettings(page: Page) {
	await page.getByRole('button', { name: /^Advanced settings/ }).click();
	const dialog = page.getByRole('dialog', { name: 'Advanced settings' });
	await expect(dialog).toBeVisible();
	return dialog;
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
	await showInputs(page, 'Budget');
	await pulls(page).fill(String(budget));
}

test('the default plan computes, with exact Guaranteed flags', async ({ page }) => {
	await open(page);
	await expect(row(page, 'Character 1 C0')).toContainText('%');
	await showInputs(page, 'Budget');
	await pulls(page).fill('180');
	await expect(row(page, 'Character 1 C0')).toContainText('100%');
	await expect(row(page, 'Character 1 C0')).toContainText('Guaranteed');
	await pulls(page).fill('179');
	await expect(row(page, 'Character 1 C0')).toContainText('> 99.99%');
	await expect(row(page, 'Character 1 C0')).not.toContainText('Guaranteed');
});

test('two-weapon objective: the card states the fewest-5★s strategy', async ({ page }) => {
	await open(page);
	await weaponPlan(page, 193);
	await showInputs(page, 'Objectives');
	const strategy = page.locator('p', { hasText: 'Strategy:' });
	await expect(strategy).toHaveText(
		'Strategy: Give up the Fate Point toward Splendor and chart Splendor again, then chart for the fewest 5★s on average.'
	);
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('83.53%');
	await page.getByText('How it charts').click();
	await expect(page.getByText('How it charts').locator('..')).toContainText(
		'With a Fate Point toward a weapon that needs 1 more copy: give it up.'
	);

	// The budget doesn't change it: keeping would give 99.55% at 206 pulls.
	await showInputs(page, 'Budget');
	await pulls(page).fill('206');
	await expect(row(page, 'Splendor \\+ Uraku')).toContainText('95.03%');
	await showInputs(page, 'Objectives');
	await expect(strategy).toContainText(
		'Give up the Fate Point toward Splendor and chart Splendor again'
	);

	// Without a Fate Point the chart changes nothing, so it is hidden; tied copies chart the first.
	const chart = page.getByRole('group', { name: 'Epitomized Path charted to' });
	// With the page's timers held, the new result can't come: the strategy shown, worked out from a
	// Fate Point, goes at once.
	await holdTimers(page);
	await chart.getByText('Uraku').click();
	await page.getByRole('group', { name: 'Fate Points' }).getByText('0', { exact: true }).click();
	await expect(strategy).toHaveCount(0);
	await page.clock.resume();
	await expect(chart).toHaveCount(0);
	await expect(strategy).toHaveText(
		'Strategy: Chart Splendor, then chart for the fewest 5★s on average.'
	);

	// An input error stops the computing, so no strategy shows for inputs the card no longer has.
	await showInputs(page, 'Starting state');
	const pity = page.getByRole('spinbutton', { name: 'Pity' });
	await pity.fill('95');
	await expect(pity).toHaveAttribute('aria-invalid', 'true');
	await expect(strategy).toHaveCount(0);
	await pity.fill('0');
	await expect(strategy).toHaveText(
		'Strategy: Chart Splendor, then chart for the fewest 5★s on average.'
	);
});

test('a milestone assumed reached reads the later ones given it, for this visit only', async ({
	page
}) => {
	await open(page);
	await page.getByRole('combobox', { name: 'Target' }).first().selectOption({ label: 'C1' });
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await showInputs(page, 'Budget');
	await pulls(page).fill('160');
	await expect(row(page, 'Weapon 2 R1')).toContainText('%');
	const before = await row(page, 'Weapon 2 R1').innerText();
	// The weapon, last in the plan, has nothing after it to read.
	await expect(results(page).getByRole('button', { name: /^Assume / })).toHaveCount(2);
	const assume = results(page).getByRole('button', { name: 'Assume Character 1 C0 reached' });
	await assume.click();
	await expect(assume).toHaveAttribute('aria-pressed', 'true');
	await expect(row(page, 'Character 1 C0')).toContainText('Reached');
	await expect(row(page, 'Weapon 2 R1')).not.toHaveText(before);
	// Given C0 within the same pulls, pulls needed is no distribution.
	await expect(page.getByText('a chance is no distribution of the pulls needed')).toBeVisible();
	const table = page.getByRole('region', { name: 'Milestone table' });
	await expect(table).not.toContainText('Median');
	// The header names the assumption, so a copied table still says what it reads.
	await expect(
		table.getByRole('columnheader', { name: 'At 160 pulls, given Character 1 C0' })
	).toBeVisible();

	// In pulls after it: C1 after C0 is guaranteed from 180, as from pity 0.
	await results(page).getByText('Pulls after it', { exact: true }).click();
	await expect(
		page.getByRole('heading', { name: 'At 160 pulls after Character 1 C0' })
	).toBeVisible();
	await expect(
		table.getByRole('columnheader', { name: 'At 160 pulls after Character 1 C0' })
	).toBeVisible();
	await pulls(page).fill('180');
	await expect(row(page, 'Character 1 C1')).toContainText('Guaranteed');
	await expect(page.getByRole('region', { name: 'Milestone table' })).toContainText('Median');

	// Not saved: a reload starts without it.
	await page.reload();
	await expect(row(page, 'Character 1 C0')).toContainText('%');
	await expect(results(page).getByRole('group', { name: 'Assumption' })).toHaveCount(0);

	// Clear puts the plain chances back.
	await results(page).getByRole('button', { name: 'Assume Character 1 C1 reached' }).click();
	await expect(row(page, 'Character 1 C1')).toContainText('Reached');
	await results(page).getByRole('button', { name: 'Clear' }).click();
	await expect(row(page, 'Character 1 C1')).toContainText('%');
});

test('invalid inputs are flagged and block the results', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Starting state');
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

test("the starting state follows the objectives, showing their banners' inputs or all", async ({
	page
}) => {
	await open(page);
	await showInputs(page, 'Starting state');
	const start = page.getByRole('region', { name: 'Starting state' });
	const banners = start.getByRole('heading', { level: 3 });
	const all = start.getByRole('switch', { name: 'Show all inputs' });
	await expect(all).not.toBeChecked();
	await expect(banners).toHaveText(['Character Event Wish']);
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await showInputs(page, 'Starting state');
	await expect(banners).toHaveText(['Character Event Wish', 'Weapon Event Wish']);

	// A value out of range blocks the results only while an objective reads it.
	await start.getByRole('spinbutton', { name: 'Pity' }).last().fill('95');
	await expect(results(page).getByRole('alert')).toContainText('Fix the highlighted inputs');
	await showInputs(page, 'Objectives');
	const startTab = page.getByRole('tab', { name: 'Starting state' });
	await expect(startTab).toHaveAccessibleDescription('Contains errors');
	await page.getByRole('button', { name: 'Remove Weapon 2' }).click();
	await expect(startTab).toHaveAccessibleDescription('');
	await showInputs(page, 'Starting state');
	await expect(banners).toHaveText(['Character Event Wish']);
	await expect(results(page).getByRole('alert')).toHaveCount(0);

	await all.check({ force: true });
	await expect(banners).toHaveText([
		'Character Event Wish',
		'Weapon Event Wish',
		'Chronicled Wish'
	]);
	await expect(start.getByRole('switch', { name: 'Enter my 4★ pity' })).toHaveCount(3);
	await expect(start.getByRole('spinbutton', { name: 'Pity' }).nth(1)).toHaveValue('95');
	await expect(results(page).getByRole('alert')).toHaveCount(0);

	// The choice is kept, and with no objective the relevant inputs are none.
	await page.waitForTimeout(400); // the autosave
	await page.reload();
	await showInputs(page, 'Starting state');
	await expect(all).toBeChecked();
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: /^Remove / }).click();
	await showInputs(page, 'Starting state');
	await expect(banners).toHaveCount(3);
	await all.uncheck({ force: true });
	await expect(banners).toHaveCount(0);
	await expect(start).toContainText("Add an objective to enter its banner's pity.");
});

test('a Chronicled objective pulls on its own pity, with Fate Points on the live wish', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: /^Remove / }).click();
	await showInputs(page, 'Starting state');
	const pity = page.getByRole('spinbutton', { name: 'Pity' });
	await expect(pity).toHaveCount(0);
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: '+ Chronicled' }).click();
	await showInputs(page, 'Starting state');
	await expect(pity).toHaveCount(1);
	await showInputs(page, 'Objectives');
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Albedo');
	await showInputs(page, 'Budget');
	await pulls(page).fill('180');
	await expect(row(page, 'Albedo C0')).toContainText('Guaranteed');
	await pulls(page).fill('179');
	await expect(row(page, 'Albedo C0')).not.toContainText('Guaranteed');

	// A Fate Point toward it makes the next 5★ the item; its own pity shortens the wait.
	await showInputs(page, 'Objectives');
	await page.getByRole('group', { name: 'Fate Points toward this item' }).getByText('1').click();
	await showInputs(page, 'Budget');
	await pulls(page).fill('90');
	await expect(row(page, 'Albedo C0')).toContainText('Guaranteed');
	await showInputs(page, 'Starting state');
	await pity.fill('80');
	await showInputs(page, 'Budget');
	await pulls(page).fill('10');
	await expect(row(page, 'Albedo C0')).toContainText('Guaranteed');

	// A weapon path counts refinements. Picking another item loses the Fate Point toward Albedo.
	// From pity 80, the 5★ within 10 pulls is the weapon half the time, and an early one leaves
	// pulls for a second (52.38%). It is certain only after one more 5★ in 90.
	await showInputs(page, 'Objectives');
	const fatePoints = page.getByRole('group', { name: 'Fate Points toward this item' });
	await page
		.getByRole('group', { name: 'Designated Items' })
		.getByText('Weapons', { exact: true })
		.click();
	await expect(fatePoints.getByRole('radio', { name: '0' })).toBeChecked();
	await page.getByRole('textbox', { name: 'Weapon', exact: true }).fill('Absolution');
	await expect(row(page, 'Absolution R1')).toContainText('52.38%');
	await showInputs(page, 'Budget');
	await pulls(page).fill('99');
	await expect(row(page, 'Absolution R1')).not.toContainText('Guaranteed');
	await pulls(page).fill('100');
	await expect(row(page, 'Absolution R1')).toContainText('Guaranteed');

	// Starglitter mode asks how many characters the wish holds; a weapon path's misses are weapons,
	// so it asks only for the 4★s.
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await showInputs(page, 'Objectives');
	const fourStars = page.getByRole('spinbutton', { name: '4★ characters' });
	const fiveStars = page.getByRole('spinbutton', { name: '5★ characters' });
	await expect(fourStars).toHaveValue('4');
	await expect(fiveStars).toHaveCount(0);
	await expect(page.getByText(/over 90 pulls here pays back about 6\.5% /)).toBeVisible();
	await showInputs(page, 'Budget');
	const fates = page.getByRole('spinbutton', { name: 'Total fates' });
	await fates.fill('96');
	await expect(row(page, 'Absolution R1')).toContainText('Guaranteed');
	// More 4★ characters to collect: more of the 4★s can be first copies, which pay nothing.
	await showInputs(page, 'Objectives');
	await fourStars.fill('50');
	await expect(row(page, 'Absolution R1')).not.toContainText('Guaranteed');
	await showInputs(page, 'Budget');
	await fates.fill('98');
	await expect(row(page, 'Absolution R1')).toContainText('Guaranteed');
	await showInputs(page, 'Objectives');
	await page
		.getByRole('group', { name: 'Designated Items' })
		.getByText('Characters', { exact: true })
		.click();
	await expect(fiveStars).toHaveValue('5');
});

test('a Chronicled card wants several items, designating them by min-E', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: /^Remove / }).click();
	await page.getByRole('button', { name: '+ Chronicled' }).click();
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Navia');
	const fiveStars = page.getByRole('spinbutton', { name: '5★ characters' });
	await expect(fiveStars).toHaveCount(0);
	const another = page.getByRole('button', { name: '+ Another character from this wish' });
	await another.click();
	// The new item's name field takes the focus; the wish's 5★ count is now read.
	const second = page.getByRole('textbox', { name: 'Character B', exact: true });
	await expect(second).toBeFocused();
	await second.fill('Clorinde');
	await expect(page.getByRole('textbox', { name: 'Character A', exact: true })).toHaveValue(
		'Navia'
	);
	await expect(fiveStars).toHaveValue('5');
	await page.getByRole('combobox', { name: 'Target' }).nth(1).selectOption('C1');
	await showInputs(page, 'Budget');
	await pulls(page).fill('300');
	await expect(row(page, 'Navia \\+ Clorinde')).toBeVisible();
	await showInputs(page, 'Objectives');
	await expect(page.locator('p', { hasText: 'Strategy:' })).toContainText(
		'Designate Clorinde, then designate for the fewest 5★s on average.'
	);
	const bar = page.getByRole('region', { name: /^At / });
	await expect(bar).toContainText('Only Navia C0 finished');
	await expect(bar).toContainText('Only Clorinde C1 finished');

	// A Fate Point toward Navia, who needs one copy against Clorinde's two: kept.
	await page.getByRole('group', { name: 'Fate Points' }).getByText('1').click();
	await page.getByRole('combobox', { name: 'Toward' }).selectOption({ label: 'Navia' });
	await expect(page.locator('p', { hasText: 'Strategy:' })).toContainText(
		'Keep the Fate Point toward Navia'
	);
	await page.getByText('How it designates').click();
	await expect(
		page.getByText('Without a Fate Point, designate the item you need the most')
	).toBeVisible();

	// A third: counts of items finished. A wish of two can't hold three.
	await another.click();
	await expect(bar).toContainText('2 of 3 characters finished');
	await fiveStars.fill('2');
	await expect(
		page
			.getByRole('group', { name: 'On this wish' })
			.getByText('This card wants 3 characters from the wish')
	).toBeVisible();
	await expect(another).toBeDisabled();
	await fiveStars.fill('5');

	// Removing Navia loses the Fate Point toward her; one item left needs no 5★ count.
	await page.getByRole('button', { name: 'Remove Navia from this wish' }).click();
	await expect(
		page.getByRole('group', { name: 'Fate Points' }).getByRole('radio', { name: '0' })
	).toBeChecked();
	await page.getByRole('button', { name: 'Remove Character 1B from this wish' }).click();
	await expect(fiveStars).toHaveCount(0);
	await expect(page.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue(
		'Clorinde'
	);
	await expect(row(page, 'Clorinde C1')).toBeVisible();
});

test('the plan autosaves and survives a reload', async ({ page }) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Furina');
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C2');
	await showInputs(page, 'Budget');
	await pulls(page).fill('250');
	await expect(row(page, 'Furina C2')).toBeVisible();
	await page.waitForTimeout(400); // autosave debounce
	await page.reload();
	await expect(page.getByRole('textbox', { name: 'Character', exact: true })).toHaveValue('Furina');
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('250');
	await expect(row(page, 'Furina C2')).toBeVisible();
});

test('share links round-trip, and restore the reader’s own plan on request', async ({
	page,
	browser
}) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('Mavuika');
	await showInputs(page, 'Budget');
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
	await showInputs(fresh, 'Budget');
	await expect(pulls(fresh)).toHaveValue('120');
	await expect(fresh).toHaveURL(/\/$/);
	await expect(fresh.getByText('You opened a shared plan')).toHaveCount(0);

	// A visitor with a different plan of their own can go back to it.
	await showInputs(fresh, 'Objectives');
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

test('a dragged card follows the pointer and lets go on release, both ways', async ({ page }) => {
	await open(page);
	await page.getByRole('textbox', { name: 'Character', exact: true }).fill('First');
	await page.getByRole('button', { name: '+ Character' }).click();
	await page.getByRole('textbox', { name: 'Character', exact: true }).nth(1).fill('Second');
	const cards = page.locator('[data-objective]');
	const names = () => cards.evaluateAll((els) => els.map((e) => e.querySelector('input')?.value));
	const held = () =>
		cards.evaluateAll((els) =>
			els.map((e) => e.className.includes('ring-2') || e.style.transform !== '')
		);
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const [a, b] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];

	// Down: a card moves past its neighbor once its leading edge crosses the neighbor's middle,
	// the same distance as going up.
	const pass = b.y + b.height / 2 - (a.y + a.height);
	const h = (await page.getByRole('button', { name: 'Drag to reorder First' }).boundingBox())!;
	const [x, y] = [h.x + h.width / 2, h.y + h.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y + pass - 10, { steps: 5 });
	expect((await cards.nth(0).boundingBox())!.y).toBeCloseTo(a.y + pass - 10, 0);
	await expect(cards.nth(1)).not.toHaveAttribute('style', /transform/);
	await page.mouse.move(x, y + pass + 10, { steps: 2 });
	await expect(cards.nth(1)).toHaveAttribute('style', /transform/);
	await page.mouse.up();
	await expect.poll(names).toEqual(['Second', 'First']);
	await expect.poll(held).toEqual([false, false]);

	// Up again, mirrored.
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const h2 = (await page.getByRole('button', { name: 'Drag to reorder First' }).boundingBox())!;
	const [a2, b2] = [(await cards.nth(0).boundingBox())!, (await cards.nth(1).boundingBox())!];
	const up = b2.y - (a2.y + a2.height / 2);
	await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2);
	await page.mouse.down();
	await page.mouse.move(h2.x + h2.width / 2, h2.y + h2.height / 2 - up - 10, { steps: 5 });
	await page.mouse.up();
	await expect.poll(names).toEqual(['First', 'Second']);
	await expect.poll(held).toEqual([false, false]);

	// Escape puts the card back.
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const h3 = (await page.getByRole('button', { name: 'Drag to reorder First' }).boundingBox())!;
	await page.mouse.move(h3.x + h3.width / 2, h3.y + h3.height / 2);
	await page.mouse.down();
	await page.mouse.move(h3.x + h3.width / 2, h3.y + 400, { steps: 5 });
	await page.keyboard.press('Escape');
	await page.mouse.up();
	await expect.poll(names).toEqual(['First', 'Second']);
	await expect.poll(held).toEqual([false, false]);

	// So does a list that changes under the drag: here the card above is removed from the
	// keyboard (pressing the handle keeps focus where it was).
	const errors: Error[] = [];
	page.on('pageerror', (e) => errors.push(e));
	await page.waitForFunction(() => document.getAnimations().length === 0);
	await page.getByRole('button', { name: 'Remove First' }).focus();
	const h4 = (await page.getByRole('button', { name: 'Drag to reorder Second' }).boundingBox())!;
	await page.mouse.move(h4.x + h4.width / 2, h4.y + h4.height / 2);
	await page.mouse.down();
	await page.mouse.move(h4.x + h4.width / 2, h4.y - 100, { steps: 5 });
	await page.keyboard.press('Enter');
	await page.mouse.move(h4.x + h4.width / 2, h4.y - 200, { steps: 5 });
	await page.mouse.up();
	await expect.poll(names).toEqual(['Second']);
	await expect.poll(held).toEqual([false]);
	expect(errors).toEqual([]);
});

test('budget from currency', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	await page.getByRole('tab', { name: 'From currency' }).click();
	await page.getByRole('spinbutton', { name: 'Intertwined Fates' }).fill('12');
	await page.getByRole('spinbutton', { name: 'Primogems' }).fill('3000');
	await page.getByRole('spinbutton', { name: 'Genesis Crystals' }).fill('295');
	await page.getByRole('spinbutton', { name: 'Masterless Starglitter' }).fill('23');
	await expect(page.getByText('95 Primogems left (65 short of the next pull)')).toBeVisible();
	await expect(results(page).getByRole('heading')).toHaveText('At 36 pulls, your budget');
	await page.getByRole('checkbox', { name: 'Include' }).first().uncheck();
	await expect(results(page).getByRole('heading')).toHaveText('At 24 pulls, your budget');

	await page.getByRole('button', { name: 'Clear all amounts' }).click();
	for (const name of [
		'Intertwined Fates',
		'Primogems',
		'Genesis Crystals',
		'Masterless Starglitter'
	]) {
		await expect(page.getByRole('spinbutton', { name })).toHaveValue('');
	}
	await expect(page.getByRole('spinbutton', { name: 'Intertwined Fates' })).toBeFocused();
	await expect(page.getByRole('button', { name: 'Clear all amounts' })).toBeDisabled();
	await expect(results(page).getByRole('heading')).toHaveText('At 0 pulls, your budget');
});

test('budget cards add up while switched on, their currency together', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	const heading = results(page).getByRole('heading');
	await expect(page.getByRole('textbox', { name: /^Name of budget/ })).toHaveCount(0);
	await page.getByRole('button', { name: '+ Budget' }).click();
	await expect(page.getByRole('heading', { name: 'Budget', exact: true })).toBeHidden();
	const name = page.getByRole('textbox', { name: 'Name of budget 2' });
	await expect(name).toBeFocused();
	await name.fill('Next version');
	const first = page.getByRole('group', { name: 'Budget 1' });
	const next = page.getByRole('group', { name: 'Next version' });
	await next.getByRole('spinbutton', { name: 'Total pulls' }).fill('60');
	await expect(heading).toHaveText('At 160 pulls, your budget');
	await expect(page.getByText('Total: 160 pulls')).toBeVisible();
	await expect(page.getByText('100 (Budget 1) + 60 (Next version)')).toBeVisible();

	// Switched off, a card isn't counted; with none on there is no budget.
	await next.getByRole('switch', { name: 'Count Next version' }).uncheck({ force: true });
	await expect(heading).toHaveText('At 100 pulls, your budget');
	await first.getByRole('switch', { name: 'Count Budget 1' }).uncheck({ force: true });
	await expect(results(page).getByText('Turn on a budget to see the odds.')).toBeVisible();
	await expect(page.getByText('Turn on a budget to count it.')).toBeVisible();
	await first.getByRole('switch').check({ force: true });
	await next.getByRole('switch').check({ force: true });

	// 18 + 75 pulls, and the 120 + 50 Primogems left over make another.
	for (const [card, gems] of [
		[first, '3000'],
		[next, '12050']
	] as const) {
		await card.getByRole('tab', { name: 'From currency' }).click();
		await card.getByRole('spinbutton', { name: 'Primogems' }).fill(gems);
	}
	await expect(heading).toHaveText('At 94 pulls, your budget');
	await expect(
		page.getByText('18 (Budget 1) + 75 (Next version) + 1 (leftover currency combined)')
	).toBeVisible();
	await expect(page.getByText(/^Together: 10 Primogems left \(150 short/)).toBeVisible();

	// Back to one card, the panel is as before.
	await page.getByRole('button', { name: 'Remove Next version' }).click();
	await expect(heading).toHaveText('At 18 pulls, your budget');
	await expect(page.getByRole('textbox', { name: /^Name of budget/ })).toHaveCount(0);
	await expect(page.getByText(/^Total:/)).toHaveCount(0);
});

test('the counter helper works the counter out from the latest 5★s', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Starting state');
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	// An empty row at the top of the list takes the next, earlier 5★.
	const adder = dialog.getByRole('group', { name: /^Add (your latest 5★|the 5★ before these)$/ });
	const add = (r: string) => adder.getByRole('button', { name: r, exact: true }).click();
	await expect(adder).toHaveAccessibleName('Add your latest 5★');
	await expect(dialog.getByRole('button', { name: 'Use counter', exact: true })).toBeDisabled();
	const entries = dialog
		.getByRole('list', { name: 'Your 5★s, oldest at the top' })
		.getByRole('listitem');
	const remove = dialog.getByRole('button', { name: 'Remove this 5★' });
	// Entered from the latest back, each one above the last: the list reads oldest first. Before
	// the oldest the counter follows the long run. A featured 5★ right after a loss was
	// guaranteed; the oldest could have been either.
	await add('Lost 50/50');
	await expect(entries.first()).toContainText('Latest');
	await expect(adder).toHaveAccessibleName('Add the 5★ before these');
	// The 5★ after a lost 50/50 is guaranteed featured, so no loss can come right before a loss.
	// Focus moves on from the disabled button.
	const lost = adder.getByRole('button', { name: 'Lost 50/50', exact: true });
	await expect(lost).toBeDisabled();
	await expect(adder.getByRole('button', { name: 'Featured', exact: true })).toBeFocused();
	await expect(lost).toHaveAccessibleDescription(
		"Can't be a lost 50/50: the 5★ after it would have been guaranteed featured."
	);
	await add('Featured');
	await expect(lost).toBeEnabled();
	for (const r of ['Lost 50/50', 'Featured']) await add(r);
	await expect(entries.last()).toHaveText(/^\s*Lost 50\/50\s+Latest/);
	await expect(entries.nth(2)).toContainText('Featured · guaranteed');
	await expect(entries.first()).toHaveText(/^\s*Featured\s*→/);
	await expect(remove).toHaveCount(1);
	await expect(dialog).toContainText(/Counter 2 \([\d.]+%\) or 3 \([\d.]+%\)/);
	await expect(dialog.getByRole('button', { name: 'Use these odds' })).toBeEnabled();
	// A loss before it makes three losses in a row: settled. Earlier 5★s can't change it, so the
	// add row goes and focus moves on to using the result.
	await add('Lost 50/50');
	await expect(entries.first()).toHaveText(/^\s*Lost 50\/50\s*→/);
	await expect(entries.nth(1)).toContainText('Featured · guaranteed');
	await expect(dialog.getByText('Settled: counter 3', { exact: true })).toBeVisible();
	await expect(dialog).toContainText("Next 5★ guaranteed featured. Earlier 5★s can't change it.");
	await expect(adder).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: 'Use counter 3' })).toBeFocused();
	// Removing the oldest brings it back.
	await remove.click();
	await expect(adder).toBeVisible();
	await expect(remove).toBeFocused();
	await add('Lost 50/50');
	await dialog.getByRole('button', { name: 'Use counter 3' }).click();
	await expect(dialog).toBeHidden();
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await expect(counter.getByRole('radio', { name: '3' })).toBeChecked();
	await expect(page.getByText('Settled by your latest 5★s.')).toBeVisible();
	await expect(
		page.getByRole('switch', { name: 'Next 5★ guaranteed featured' }).first()
	).toBeChecked();

	// The entries are kept for next time.
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	await expect(entries).toHaveCount(5);
	// Back to 5.0, the replay starts from counter 1, and there is nothing earlier to add.
	await dialog.getByRole('button', { name: 'Clear' }).click();
	await expect(adder.getByRole('button', { name: 'Featured', exact: true })).toBeFocused();
	await add('Lost 50/50');
	await expect(dialog).toContainText(/Counter 1 \([\d.]+%\), 2 \([\d.]+%\) or 3/);
	const v5 = () => adder.getByRole('button', { name: 'none since 5.0' }).click();
	await v5();
	await expect(dialog.getByText('Start of 5.0 (2024-08-28)')).toBeVisible();
	await expect(dialog.getByText('Settled: counter 2', { exact: true })).toBeVisible();
	await expect(dialog).toContainText(
		'Next 5★ guaranteed featured. Replayed from counter 1 at 5.0.'
	);
	await expect(adder).toHaveCount(0);
	// Its row can be taken back off.
	await dialog.getByRole('button', { name: 'Remove the start of 5.0' }).click();
	await expect(adder.getByRole('button', { name: 'Featured', exact: true })).toBeFocused();
	await v5();
	// A lost first 5★ since 5.0 had no guarantee from before it, so nothing more is asked.
	const before = dialog.getByRole('group', { name: 'Was your last 5★ before 5.0 a lost 50/50?' });
	await expect(before).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Use counter 2' }).click();
	await expect(counter.getByRole('radio', { name: '2' })).toBeChecked();

	// A featured first 5★ since 5.0 was guaranteed if a 50/50 lost before 5.0 carried over.
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	await dialog.getByRole('button', { name: 'Clear' }).click();
	await add('Featured');
	await v5();
	await expect(before.getByRole('radio', { name: 'Yes' })).toBeFocused();
	await expect(dialog).toContainText('Answer whether your last 5★ before 5.0 was a lost 50/50.');
	await expect(entries.first()).toContainText('→ counter 0 or 1');
	await expect(dialog.getByRole('button', { name: 'Use these odds' })).toBeDisabled();
	await before.getByText('Yes', { exact: true }).click();
	await expect(dialog.getByText('Settled: counter 1', { exact: true })).toBeVisible();
	await expect(dialog).toContainText('Replayed from counter 1 at 5.0, with the guarantee from');
	await expect(entries.first()).toContainText('Featured · guaranteed');
	await before.getByText('No, or none').click();
	await expect(dialog.getByText('Settled: counter 0', { exact: true })).toBeVisible();
	await expect(entries.first()).toContainText('Featured · won 50/50');
	// With no 5★s since, the guarantee is still to come.
	await remove.click();
	await before.getByText('Yes', { exact: true }).click();
	await expect(dialog.getByText('Settled: counter 1', { exact: true })).toBeVisible();
	await dialog.getByRole('button', { name: 'Use counter 1' }).click();
	await expect(counter.getByRole('radio', { name: '1', exact: true })).toBeChecked();
	await expect(
		page.getByRole('switch', { name: 'Next 5★ guaranteed featured' }).first()
	).toBeChecked();
});

test('the counter helper can forget the 5★s it was given', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Starting state');
	const helperButton = page.getByRole('button', { name: 'Calculate my counter' });
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	const entries = dialog
		.getByRole('list', { name: 'Your 5★s, oldest at the top' })
		.getByRole('listitem');
	const forget = dialog.getByRole('button', { name: 'Forget my 5★s' });
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await helperButton.click();
	await dialog.getByRole('button', { name: 'Capturing Radiance', exact: true }).click();
	await dialog.getByRole('button', { name: 'Use counter 1' }).click();
	await expect(counter.getByRole('radio', { name: '1', exact: true })).toBeChecked();

	// Clearing and cancelling keeps them.
	await helperButton.click();
	await dialog.getByRole('button', { name: 'Clear' }).click();
	await expect(entries).toHaveCount(0);
	await dialog.getByRole('button', { name: 'Cancel' }).click();
	await helperButton.click();
	await expect(entries).toHaveCount(1);

	// Saving the emptied list forgets them, and the counter they gave goes back to Unknown.
	await dialog.getByRole('button', { name: 'Clear' }).click();
	await expect(dialog.getByText('No 5★s entered.')).toBeVisible();
	await expect(dialog).toContainText(
		'Forgetting the ones you entered before sets the counter back to Unknown.'
	);
	await forget.click();
	await expect(dialog).toBeHidden();
	await expect(counter.getByRole('radio', { name: 'Unknown' })).toBeChecked();
	await helperButton.click();
	await expect(entries).toHaveCount(0);
	await expect(forget).toHaveCount(0);
	await expect(dialog.getByRole('button', { name: 'Use counter', exact: true })).toBeDisabled();
	await page.keyboard.press('Escape');

	// A counter set by hand afterwards stays.
	await helperButton.click();
	await dialog.getByRole('button', { name: 'Capturing Radiance', exact: true }).click();
	await dialog.getByRole('button', { name: 'Use counter 1' }).click();
	await counter.getByText('2', { exact: true }).click();
	await helperButton.click();
	await expect(entries).toHaveCount(1);
	await dialog.getByRole('button', { name: 'Clear' }).click();
	await expect(dialog).toContainText(
		'Forgetting the ones you entered before leaves the counter as it is.'
	);
	await forget.click();
	await expect(counter.getByRole('radio', { name: '2', exact: true })).toBeChecked();
	await helperButton.click();
	await expect(entries).toHaveCount(0);
});

/** A share link of the default plan at 120 pulls, made in another browser context. */
async function linkAt120(browser: Browser) {
	const other = await browser.newPage();
	await open(other);
	await showInputs(other, 'Budget');
	await pulls(other).fill('120');
	await other.getByRole('button', { name: 'Copy share link' }).click();
	const link = await other.getByRole('textbox', { name: 'Share link' }).inputValue();
	await other.close();
	return link;
}

/** The counter helper with one Capturing Radiance entered and used, saved by the autosave. */
async function helperWithOneFiveStar(page: Page) {
	const helperButton = page.getByRole('button', { name: 'Calculate my counter' });
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	const entries = dialog
		.getByRole('list', { name: 'Your 5★s, oldest at the top' })
		.getByRole('listitem');
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await open(page);
	await showInputs(page, 'Starting state');
	await helperButton.click();
	await dialog.getByRole('button', { name: 'Capturing Radiance', exact: true }).click();
	await dialog.getByRole('button', { name: 'Use counter 1' }).click();
	await expect(counter.getByRole('radio', { name: '1', exact: true })).toBeChecked();
	await page.waitForTimeout(400);
	const forget = async () => {
		await helperButton.click();
		await expect(entries).toHaveCount(1);
		await dialog.getByRole('button', { name: 'Clear' }).click();
		await dialog.getByRole('button', { name: 'Forget my 5★s' }).click();
		await expect(dialog).toBeHidden();
	};
	/** Restores the plan a share link set aside, and checks its 5★s are gone. */
	const restoreForgotten = async () => {
		await page.getByRole('button', { name: 'Restore my plan' }).click();
		await showInputs(page, 'Budget');
		await expect(pulls(page)).toHaveValue('100');
		await showInputs(page, 'Starting state');
		await expect(counter.getByRole('radio', { name: 'Unknown' })).toBeChecked();
		await helperButton.click();
		await expect(entries).toHaveCount(0);
	};
	return { helperButton, entries, forget, restoreForgotten };
}

test('forgetting the 5★s forgets them in the plan a share link set aside too', async ({
	page,
	browser
}) => {
	const link = await linkAt120(browser);
	const helper = await helperWithOneFiveStar(page);
	// The link sets this plan aside; the shared one keeps this browser's 5★s, which are forgotten.
	await page.goto(link);
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('120');
	await showInputs(page, 'Starting state');
	await helper.forget();
	await helper.restoreForgotten();
});

test('5★s forgotten just before a share link opens stay forgotten', async ({ page, browser }) => {
	const link = await linkAt120(browser);
	const helper = await helperWithOneFiveStar(page);
	// Opened before the autosave could save the forgetting: the page's timers are held.
	await holdTimers(page);
	await helper.forget();
	await page.goto(link);
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('120');
	await showInputs(page, 'Starting state');
	await helper.helperButton.click();
	await expect(helper.entries).toHaveCount(0);
	await page.keyboard.press('Escape');
	await helper.restoreForgotten();
	await page.clock.resume();
});

test('the planner keeps its plan across pages when storage refuses writes', async ({
	page,
	browser
}) => {
	const link = await linkAt120(browser);
	await open(page);
	// Saved at 100 pulls, then nothing more can be.
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem('genshin-gacha-calc:plan')))
		.toContain('"pulls":100');
	await page.evaluate(() => {
		Storage.prototype.setItem = () => {
			throw new DOMException('Full', 'QuotaExceededError');
		};
	});
	await showInputs(page, 'Budget');
	await pulls(page).fill('150');
	await page.goto(link);
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('120');
	// To the methodology and back, in the app: the shared plan is still the one shown.
	await page.getByRole('link', { name: 'How the odds are computed' }).click();
	await page.getByRole('link', { name: '← Back to the planner' }).click();
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('120');
	await page.getByRole('button', { name: 'Restore my plan' }).click();
	await expect(pulls(page)).toHaveValue('150');
	await page.getByRole('link', { name: 'How the odds are computed' }).click();
	await expect(page.getByRole('heading', { name: 'How the odds are computed' })).toBeVisible();
	await page.goBack();
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('150');
});

test('a share link opens over the plan on the page when storage refuses writes', async ({
	page,
	browser
}) => {
	const link = await linkAt120(browser);
	const helper = await helperWithOneFiveStar(page);
	// The saved copy still has the 5★s, and nothing new can be saved.
	await page.evaluate(() => {
		Storage.prototype.setItem = () => {
			throw new DOMException('Full', 'QuotaExceededError');
		};
	});
	await helper.forget();
	await page.waitForTimeout(400); // the autosave tries, and fails
	await page.goto(link);
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('120');
	await showInputs(page, 'Starting state');
	await helper.helperButton.click();
	await expect(helper.entries).toHaveCount(0);
	await page.keyboard.press('Escape');
	// The plan set aside comes back, without its 5★s.
	await helper.restoreForgotten();
});

test('the counter-2 field takes typed digits and then shows the setting used', async ({ page }) => {
	await open(page);
	const settings = await openSettings(page);
	const field = page.getByRole('spinbutton', { name: '50/50 win chance at Radiance counter 2' });
	await field.click();
	await page.keyboard.press('ControlOrMeta+a');
	await field.pressSequentially('99.9999');
	await expect(field).toHaveValue('99.9999');
	// It is stored in 0.01% steps, which the chip shows at once and the field once left.
	const chip = page.getByText(/^\s*Custom Radiance:/);
	await expect(chip).toContainText('Custom Radiance: 100.00% at counter 2');
	await page.keyboard.press('Tab');
	await expect(field).toHaveValue('100.00');
	// Even where the step leaves the stored value as it was.
	await field.fill('99.9999');
	await field.blur();
	await expect(field).toHaveValue('100.00');
	// Enter ends an edit too.
	await field.fill('60.004');
	await field.press('Enter');
	await expect(field).toHaveValue('60.00');
	// Outside an edit, a setting changed elsewhere shows at once, focus or not.
	await page
		.getByRole('button', { name: /^Reset to default/ })
		.evaluate((b: HTMLElement) => b.click());
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('54.49');
	// A plan replaced during an edit ends it: here a share link opened on the page. (With the
	// clipboard allowed, copying it leaves focus alone.)
	await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
	await field.fill('50');
	await field.blur();
	await settings.getByRole('button', { name: 'Done' }).click();
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	await openSettings(page);
	await field.fill('100');
	await field.blur();
	await field.focus();
	await page.keyboard.press('ControlOrMeta+a');
	await field.pressSequentially('99.9999');
	await page.evaluate((hash) => (location.hash = hash), new URL(link).hash);
	await expect(field).toBeFocused();
	await expect(field).toHaveValue('50.00');
});

test('a counter settled by the latest 5★s follows the counter-2 setting', async ({ page }) => {
	await open(page);
	const w2 = page.getByRole('spinbutton', { name: '50/50 win chance at Radiance counter 2' });
	await openSettings(page);
	await w2.fill('100');
	await page.keyboard.press('Escape');
	await showInputs(page, 'Starting state');
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	// At 100% counter 2 can't lose, so the oldest loss came from counter 1.
	for (const r of ['Lost 50/50', 'Featured', 'Lost 50/50']) {
		await dialog.getByRole('button', { name: r, exact: true }).click();
	}
	await dialog.getByRole('button', { name: 'Use counter 2' }).click();
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await expect(counter.getByRole('radio', { name: '2', exact: true })).toBeChecked();
	// Below 100% it could have come from counter 2 as well.
	await openSettings(page);
	await w2.fill('99.99');
	await page.keyboard.press('Escape');
	await expect(counter.getByRole('radio', { name: '2 or 3' })).toBeChecked();
	// Close to certain, but not certain: never 100% or 0%.
	await expect(page.getByText('Odds given your latest 5★s: 2: > 99.9% · 3: < 0.1%.')).toBeVisible();
});

test('the 5★s behind a counter travel with share links and are checked against the setting', async ({
	page,
	browser
}) => {
	await open(page);
	await showInputs(page, 'Starting state');
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	for (const r of ['Lost 50/50', 'Featured', 'Lost 50/50']) {
		await dialog.getByRole('button', { name: r, exact: true }).click();
	}
	await dialog.getByRole('button', { name: 'none since 5.0' }).click();
	await dialog.getByRole('button', { name: 'Use counter 3' }).click();
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await expect(counter.getByRole('radio', { name: '3', exact: true })).toBeChecked();
	await expect(
		page
			.getByRole('region', { name: 'Starting state' })
			.getByText('Replayed from counter 1 at 5.0.')
	).toBeVisible();
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue();

	const fresh = await browser.newPage();
	await fresh.goto(link);
	// At 100% counter 2 can't lose, so the same 5★s turn impossible.
	await showInputs(fresh, 'Starting state');
	await openSettings(fresh);
	await fresh
		.getByRole('spinbutton', { name: '50/50 win chance at Radiance counter 2' })
		.fill('100');
	await fresh.keyboard.press('Escape');
	await expect(
		fresh
			.getByText(
				'Your 5★ results for the counter include an impossible step. Fix it in Calculate my counter.'
			)
			.first()
	).toBeVisible();
	// The reader's helper opens with them, to fix.
	await fresh.getByRole('button', { name: 'Calculate my counter' }).click();
	const helper = fresh.getByRole('dialog', { name: 'Calculate Radiance counter' });
	await expect(
		helper.getByRole('list', { name: 'Your 5★s, oldest at the top' }).getByRole('listitem')
	).toHaveCount(3);
	await expect(helper.getByText('Start of 5.0 (2024-08-28)')).toBeVisible();
	await expect(helper).toContainText('with its 50/50 win chance at 100%, a 50/50 cannot be lost');
	await fresh.close();
});

test('5★s that leave the counter open give the planner its odds', async ({ page }) => {
	await open(page);
	const before = await results(page).innerText();
	await showInputs(page, 'Starting state');
	await page.getByRole('button', { name: 'Calculate my counter' }).click();
	const dialog = page.getByRole('dialog', { name: 'Calculate Radiance counter' });
	// Featured twice, then lost: the second won its 50/50, leaving 0 or 1 before the loss.
	for (const r of ['Lost 50/50', 'Featured', 'Featured']) {
		await dialog.getByRole('button', { name: r, exact: true }).click();
	}
	await expect(dialog).toContainText('Counter 1 (77.8%) or 2 (22.2%), next 5★ guaranteed featured');
	await dialog.getByRole('button', { name: 'Use these odds' }).click();
	const counter = page.getByRole('group', { name: 'Capturing Radiance counter' });
	await expect(counter.getByRole('radio', { name: '1 or 2' })).toBeChecked();
	await expect(page.getByText('Odds given your latest 5★s: 1: 77.8% · 2: 22.2%.')).toBeVisible();
	const guaranteed = page.getByRole('switch', { name: 'Next 5★ guaranteed featured' }).first();
	await expect(guaranteed).toBeChecked();
	await expect(results(page)).not.toHaveText(before);

	// The latest 5★ decides the guarantee: changing it leaves the odds for Unknown.
	await guaranteed.click({ force: true });
	await expect(counter.getByRole('radio', { name: 'Unknown' })).toBeChecked();
	await expect(counter.getByRole('radio', { name: '1 or 2' })).toHaveCount(0);
	await expect(page.getByText('Counter set to Unknown')).toBeVisible();
});

test('the counter-2 setting is out of the way, shows when custom and resets', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Starting state');
	// Not in the starting state: behind the header's gear.
	await expect(
		page.getByRole('region', { name: 'Starting state' }).getByText('Advanced')
	).toHaveCount(0);
	const gear = page.getByRole('button', { name: /^Advanced settings/ });
	await expect(gear).toHaveAccessibleName('Advanced settings');
	const settings = await openSettings(page);
	await expect(settings.getByText('→ long-run featured rate 55.00%')).toBeVisible();
	const field = settings.getByRole('spinbutton', {
		name: '50/50 win chance at Radiance counter 2'
	});
	await field.fill('60');
	const chip = results(page).getByRole('button', { name: /^Custom Radiance:/ });
	await expect(chip).toHaveText('Custom Radiance: 60.00% at counter 2 (default 54.49%)');
	// Changes apply at once; the dialog only closes, and focus goes back to the gear.
	await settings.getByRole('button', { name: 'Done' }).click();
	await expect(settings).toBeHidden();
	await expect(gear).toBeFocused();
	await expect(gear).toHaveAccessibleName('Advanced settings (custom Radiance)');
	// The chip opens the setting it shows.
	await chip.click();
	await expect(settings).toBeVisible();
	await settings.getByRole('button', { name: /^Reset to default/ }).click();
	await expect(page.getByText(/Custom Radiance:/)).toHaveCount(0);
	await expect(field).toHaveValue('54.49');
	await page.keyboard.press('Escape');
	await expect(settings).toBeHidden();
	// The chip that opened it is gone, so focus goes to the gear, not the page.
	await expect(gear).toBeFocused();
	await expect(gear).toHaveAccessibleName('Advanced settings');
});

test('the confidence picker is at the top right of pulls needed, even when it wraps', async ({
	page
}) => {
	for (const width of [320, 1280]) {
		await page.setViewportSize({ width, height: 900 });
		await open(page);
		const fig = neededFig(page);
		const title = fig.getByRole('heading', { name: 'Pulls needed' });
		const picker = fig.getByRole('group', { name: 'Confidence' });
		const [f, t, p] = [
			await fig.boundingBox(),
			await title.boundingBox(),
			await picker.boundingBox()
		];
		expect(f!.x + f!.width - (p!.x + p!.width)).toBeLessThan(1);
		// Beside the title, or on the line under it at 320 px.
		expect(p!.y).toBeLessThanOrEqual(t!.y + t!.height + 8.5);
	}
});

test('phone width has no horizontal scroll', async ({ page }) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await open(page);
	await weaponPlan(page, 193);
	await page.getByRole('tab', { name: 'From currency' }).click();
	for (const section of ['Budget', 'Starting state', 'Objectives'] as const) {
		await showInputs(page, section);
		const overflow = await page.evaluate(
			() => document.documentElement.scrollWidth - document.documentElement.clientWidth
		);
		expect(overflow).toBe(0);
	}
});

// -- Charts (phase 4) -----------------------------------------------------------------------------

const curves = (page: Page) => page.getByRole('figure', { name: /^Chance of reaching/ });
const heading = (page: Page) => results(page).getByRole('heading', { level: 2 });

/** The default character, aiming for C1. */
async function twoCopies(page: Page, budget: number) {
	await open(page);
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C1');
	await showInputs(page, 'Budget');
	await pulls(page).fill(String(budget));
	await expect(row(page, 'Character 1 C1')).toBeVisible();
}

const goldLine = (page: Page, unit = 'pulls') =>
	curves(page).getByRole('slider', { name: `Show the results at a number of ${unit}` });

async function drag(page: Page, from: Locator, toX: number) {
	await from.scrollIntoViewIfNeeded();
	const b = (await from.boundingBox())!;
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.down();
	await page.mouse.move(toX, b.y + b.height / 2, { steps: 8 });
	await page.mouse.up();
}

const backButton = (page: Page) => results(page).getByRole('button', { name: /Back to budget/ });
const neededFig = (page: Page) => page.getByRole('figure', { name: /needed$/ });
/** The pointer strips of the pulls-needed chart: the gold line (drag) and the budget line (click). */
const neededGold = (page: Page) => neededFig(page).locator('div.cursor-ew-resize');
const neededBudget = (page: Page) => neededFig(page).locator('div.cursor-pointer');

test('the gold line shows other pull counts and leaves the budget alone', async ({ page }) => {
	await twoCopies(page, 150); // a range to 360 pulls
	const handle = goldLine(page);
	await expect(handle).toHaveText('150');
	await expect(heading(page)).toHaveText('At 150 pulls, your budget');
	await expect(backButton(page)).toHaveCount(0);
	await expect(curves(page).locator('svg path').first()).toBeVisible();
	// Both kinds of dot are explained.
	await expect(curves(page)).toContainText('Dots at the top (100% line): guaranteed from there.');
	await expect(curves(page)).toContainText('The other dots just pin each label to its curve.');

	const b = (await handle.boundingBox())!;
	await drag(page, handle, b.x + b.width / 2 + 120);
	const at = Number(await handle.textContent());
	expect(at).toBeGreaterThan(150);
	await expect(heading(page)).toHaveText(`At ${at} pulls`);
	await expect(backButton(page)).toHaveText('← Back to budget: 150');
	await expect(pulls(page)).toHaveValue('150');
	await expect(curves(page).locator('line[stroke-dasharray]')).toHaveCount(1); // the budget
	await expect(page.getByRole('region', { name: 'All milestones' })).toContainText(
		`At ${at} pulls`
	);

	await handle.focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText(`At ${at + 10} pulls`);
	await page.keyboard.press('ArrowLeft');
	await expect(heading(page)).toHaveText(`At ${at + 9} pulls`);
	await expect(pulls(page)).toHaveValue('150');

	await backButton(page).click();
	await expect(heading(page)).toHaveText('At 150 pulls, your budget');
	await expect(handle).toHaveText('150');
	await expect(curves(page).locator('line[stroke-dasharray]')).toHaveCount(0);

	// A direct budget can take the count; a new budget is where the results go back to.
	await handle.focus();
	await page.keyboard.press('PageUp');
	await page.getByRole('button', { name: 'Use 160 from the charts' }).click();
	await expect(pulls(page)).toHaveValue('160');
	await expect(heading(page)).toHaveText('At 160 pulls, your budget');
	await handle.focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText('At 170 pulls');
	await pulls(page).fill('120');
	await expect(heading(page)).toHaveText('At 120 pulls, your budget');
});

test('a currency budget can be explored too', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	await page.getByRole('tab', { name: 'From currency' }).click();
	await page.getByRole('spinbutton', { name: 'Intertwined Fates' }).fill('90');
	await expect(heading(page)).toHaveText('At 90 pulls, your budget');
	const handle = goldLine(page);
	await handle.focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText('At 100 pulls');
	await expect(backButton(page)).toHaveText('← Back to budget: 90');
	await expect(page.getByRole('button', { name: /from the charts/ })).toHaveCount(0);
	await page.getByRole('spinbutton', { name: 'Primogems' }).fill('1600');
	await expect(heading(page)).toHaveText('At 100 pulls, your budget');
});

test('with budget cards, a direct card can take the count from the charts', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	await page.getByRole('button', { name: '+ Budget' }).click();
	const first = page.getByRole('group', { name: 'Budget 1' });
	const second = page.getByRole('group', { name: 'Budget 2' });
	await second.getByRole('spinbutton', { name: 'Total pulls' }).fill('60');
	await expect(heading(page)).toHaveText('At 160 pulls, your budget');
	const handle = goldLine(page);
	await handle.focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText('At 170 pulls');
	// The card takes what the others don't give.
	await second.getByRole('button', { name: 'Use 170 from the charts' }).click();
	await expect(second.getByRole('spinbutton', { name: 'Total pulls' })).toHaveValue('70');
	await expect(heading(page)).toHaveText('At 170 pulls, your budget');
	// Below what the others give, only the first card can.
	await handle.focus();
	for (let i = 0; i < 8; i++) await page.keyboard.press('PageDown');
	await expect(heading(page)).toHaveText('At 90 pulls');
	await expect(second.getByRole('button', { name: /from the charts/ })).toHaveCount(0);
	await first.getByRole('button', { name: 'Use 90 from the charts' }).click();
	await expect(first.getByRole('spinbutton', { name: 'Total pulls' })).toHaveValue('20');
	await expect(heading(page)).toHaveText('At 90 pulls, your budget');
});

test('the explored count stays through a card not counted, but not a new Starglitter left over', async ({
	page
}) => {
	await open(page);
	await showInputs(page, 'Budget');
	await page.getByRole('button', { name: '+ Budget' }).click();
	await page
		.getByRole('group', { name: 'Budget 2' })
		.getByRole('switch', { name: 'Count Budget 2' })
		.uncheck({ force: true });
	await goldLine(page).focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText('At 110 pulls');
	await page.getByRole('button', { name: 'Remove Budget 2' }).click();
	await expect(heading(page)).toHaveText('At 110 pulls');
	await expect(backButton(page)).toHaveText('← Back to budget: 100');

	// In Starglitter mode the Starglitter left over joins the refunds: a new amount is a new budget,
	// though the fates stay 100.
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await page.getByRole('tab', { name: 'From currency' }).click();
	await page.getByRole('spinbutton', { name: 'Intertwined Fates' }).fill('100');
	await page.getByRole('spinbutton', { name: 'Masterless Starglitter' }).fill('1');
	await expect(heading(page)).toHaveText('At 100 fates, your budget');
	await goldLine(page, 'fates').focus();
	await page.keyboard.press('PageUp');
	await expect(heading(page)).toHaveText('At 110 fates');
	await page.getByRole('spinbutton', { name: 'Masterless Starglitter' }).fill('4');
	await expect(heading(page)).toHaveText('At 100 fates, your budget');
});

test('budget tabs take the arrow keys, and a removed card leaves the focus in the panel', async ({
	page
}) => {
	await open(page);
	await showInputs(page, 'Budget');
	const tab = (name: string) => page.getByRole('tab', { name });
	await tab('Total pulls').focus();
	await page.keyboard.press('ArrowRight');
	await expect(tab('From currency')).toBeFocused();
	await expect(tab('From currency')).toHaveAttribute('aria-selected', 'true');
	await expect(tab('Total pulls')).toHaveAttribute('tabindex', '-1');
	await expect(page.getByRole('tabpanel', { name: 'From currency' })).toBeVisible();
	await page.keyboard.press('Home');
	await expect(tab('Total pulls')).toBeFocused();
	await expect(page.getByRole('tabpanel', { name: 'Total pulls' })).toBeVisible();

	// Removed from the keyboard, a card hands the focus to the remove button in its place; the
	// last card left has none, so it goes to "+ Budget".
	const add = page.getByRole('button', { name: '+ Budget' });
	await add.click();
	await add.click();
	await page.getByRole('textbox', { name: 'Name of budget 3' }).fill('Third');
	await page.getByRole('button', { name: 'Remove Budget 2' }).focus();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Remove Third' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(add).toBeFocused();
});

test('a removed objective or 4★ card leaves the focus in its list', async ({ page }) => {
	await open(page);
	const remove = (card: Locator) => card.getByRole('button', { name: /^Remove / });

	// Tracked 4★s: the remove button in the removed card's place, then, with none left, "+ 4★".
	const addFourStar = page.getByRole('button', { name: '+ 4★' });
	await addFourStar.click();
	await addFourStar.click();
	const fourStars = page.locator('[data-four-star]');
	await remove(fourStars.nth(0)).focus();
	await page.keyboard.press('Enter');
	await expect(fourStars).toHaveCount(1);
	await expect(remove(fourStars.nth(0))).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(fourStars).toHaveCount(0);
	await expect(addFourStar).toBeFocused();

	// Objectives: the one in its place, the one before it for the last card, then "+ Character".
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: '+ Chronicled' }).click();
	const objectives = page.locator('[data-objective]');
	await remove(objectives.nth(1)).focus();
	await page.keyboard.press('Enter');
	await expect(objectives).toHaveCount(2);
	await expect(remove(objectives.nth(1))).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(objectives).toHaveCount(1);
	await expect(remove(objectives.nth(0))).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(objectives).toHaveCount(0);
	await expect(page.getByRole('button', { name: '+ Character' })).toBeFocused();
});

test('with every budget switched off, the 4★ tab and the phone bar ask for one', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ 4★' }).click();
	await page.getByRole('tab', { name: '4★ copies' }).click();
	await showInputs(page, 'Budget');
	await page.getByRole('button', { name: '+ Budget' }).click();
	for (const name of ['Budget 1', 'Budget 2'])
		await page
			.getByRole('group', { name })
			.getByRole('switch', { name: `Count ${name}` })
			.uncheck({ force: true });
	await expect(results(page).getByText('Turn on a budget to see the odds.')).toBeVisible();
	await expect(results(page).locator('[data-four-star]')).toHaveCount(0);

	// A counted card with an invalid amount isn't missing: it needs fixing.
	await page.setViewportSize({ width: 390, height: 800 });
	const bar = page.getByRole('region', { name: 'Quick budget' });
	await expect(bar).toContainText('Turn on a budget');
	const first = page.getByRole('group', { name: 'Budget 1' });
	await first.getByRole('switch', { name: 'Count Budget 1' }).check({ force: true });
	await first.getByRole('spinbutton', { name: 'Total pulls' }).fill('-1');
	await expect(bar).toContainText('Fix the budget');
	await first.getByRole('spinbutton', { name: 'Total pulls' }).fill('');
	await expect(bar).toContainText('Enter a budget');
});

test('budget edits send no computation, except the Starglitter left over', async ({ page }) => {
	await page.addInitScript(() => {
		const w = window as unknown as { enginePosts: number };
		w.enginePosts = 0;
		const post = Worker.prototype.postMessage;
		Worker.prototype.postMessage = function (this: Worker, ...args: [unknown]) {
			w.enginePosts++;
			return post.apply(this, args);
		};
	});
	await open(page);
	await showInputs(page, 'Budget');
	const posts = () =>
		page.evaluate(() => (window as unknown as { enginePosts: number }).enginePosts);
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await page.getByRole('tab', { name: 'From currency' }).click();
	const fates = page.getByRole('spinbutton', { name: 'Intertwined Fates' });
	await fates.fill('10');
	await expect(heading(page)).toHaveText('At 10 fates, your budget');
	await page.waitForTimeout(400); // engine debounce
	const before = await posts();
	expect(before).toBeGreaterThan(0);
	await fates.fill('11');
	await page.getByRole('spinbutton', { name: 'Primogems' }).fill('1600');
	await expect(heading(page)).toHaveText('At 21 fates, your budget');
	await page.waitForTimeout(400);
	expect(await posts()).toBe(before);
	// Starglitter that buys no fate on its own joins the refunds, so it is engine input.
	await page.getByRole('spinbutton', { name: 'Masterless Starglitter' }).fill('3');
	await expect.poll(posts).toBe(before + 1);
});

test('dragging the gold line keeps the range until release', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	await pulls(page).fill('150');
	const fig = curves(page);
	const handle = goldLine(page);
	const plot = fig.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	await expect(handle).toHaveText('150');
	const xmax = Number(await plot.getAttribute('aria-valuemax'));

	// Past the right edge, in steps: the line stops at the end of the range instead of chasing it.
	const area = (await plot.boundingBox())!;
	await handle.scrollIntoViewIfNeeded();
	const b = (await handle.boundingBox())!;
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.down();
	await page.mouse.move(area.x + area.width + 200, b.y + b.height / 2, { steps: 12 });
	await expect(handle).toHaveText(String(xmax));
	await expect(plot).toHaveAttribute('aria-valuemax', String(xmax));
	await page.mouse.up();
	await expect(heading(page)).toHaveText(`At ${xmax} pulls`);
	await expect(pulls(page)).toHaveValue('150');
});

for (const width of [1280, 1920]) {
	test(`the charts stack on one x frame at ${width} px, and pulls needed drags too`, async ({
		page
	}) => {
		await page.setViewportSize({ width, height: 1000 });
		await twoCopies(page, 150);
		const handle = goldLine(page);
		const centerX = async (l: Locator) => {
			const b = (await l.boundingBox())!;
			return b.x + b.width / 2;
		};
		const above = (await curves(page).boundingBox())!;
		const below = (await neededFig(page).boundingBox())!;
		expect(below.y).toBeGreaterThan(above.y + above.height);
		expect(below.x).toBe(above.x);
		expect(Math.abs((await centerX(neededGold(page))) - (await centerX(handle)))).toBeLessThan(0.5);

		// Dragging in pulls needed moves both lines together, and the budget lines line up too.
		const from = await centerX(neededGold(page));
		await drag(page, neededGold(page), from + 90);
		const at = Number(await handle.textContent());
		expect(at).toBeGreaterThan(150);
		await expect(heading(page)).toHaveText(`At ${at} pulls`);
		expect(Math.abs((await centerX(neededGold(page))) - (await centerX(handle)))).toBeLessThan(0.5);
		const dashed = (fig: Locator) => fig.locator('svg line[stroke-dasharray]');
		expect(
			Math.abs((await centerX(dashed(neededFig(page)))) - (await centerX(dashed(curves(page)))))
		).toBeLessThan(0.5);

		// Clicking either budget line goes back to the budget.
		await neededBudget(page).click();
		await expect(heading(page)).toHaveText('At 150 pulls, your budget');
		await handle.focus();
		await page.keyboard.press('PageUp');
		await expect(heading(page)).toHaveText('At 160 pulls');
		await curves(page).getByText('budget', { exact: true }).click();
		await expect(heading(page)).toHaveText('At 150 pulls, your budget');
	});
}

test('exploring moves nothing on the page', async ({ page }) => {
	for (const width of [390, 1280, 1920]) {
		await page.setViewportSize({ width, height: 900 });
		await twoCopies(page, 150);
		const watched = [
			row(page, 'Character 1 C0'),
			results(page).getByRole('figure', { name: 'Furthest milestone reached' }),
			neededFig(page),
			page.getByRole('region', { name: 'All milestones' }),
			pulls(page)
		];
		// On the page, not the viewport: focusing the handle may scroll.
		const boxes = () =>
			Promise.all(
				watched.map((l) =>
					l.evaluate((el) => {
						const r = el.getBoundingClientRect();
						return [r.x + scrollX, r.y + scrollY, r.width, r.height];
					})
				)
			);
		const before = await boxes();
		await goldLine(page).focus();
		await page.keyboard.press('PageUp');
		await expect(heading(page)).toHaveText('At 160 pulls');
		expect(await boxes(), `${width} px`).toEqual(before);
		await backButton(page).click();
		await expect(heading(page)).toHaveText('At 150 pulls, your budget');
		expect(await boxes(), `${width} px`).toEqual(before);
	}
});

test('the budget field steps by one and takes any whole number', async ({ page }) => {
	await open(page);
	await showInputs(page, 'Budget');
	await pulls(page).fill('5');
	expect(await pulls(page).evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(true);
	await page.getByRole('button', { name: 'Increase total pulls' }).click();
	await expect(pulls(page)).toHaveValue('6');
	await page.getByRole('button', { name: 'Decrease total pulls' }).click();
	await page.getByRole('button', { name: 'Decrease total pulls' }).click();
	await expect(pulls(page)).toHaveValue('4');
	// It stops at the most a budget field takes.
	await pulls(page).fill('1000000000');
	await expect(page.getByRole('button', { name: 'Increase total pulls' })).toBeDisabled();
});

test('the curves switch view, span every guarantee, hide series, and read out by keyboard', async ({
	page
}) => {
	await twoCopies(page, 100);
	const fig = curves(page);
	await fig.getByText('Per pull').click();
	await expect(fig.getByRole('heading')).toHaveText('Chance of reaching it on exactly this pull');
	await fig.getByText('Cumulative').click();
	await expect(fig.getByRole('heading')).toHaveText('Chance of reaching each milestone');

	const plot = fig.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	await expect(plot).toHaveAttribute('aria-valuemax', '360'); // C1's last guarantee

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
	await showInputs(page, 'Objectives');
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

test('pulls needed and the table agree; the table copies in milestone order', async ({
	page,
	context
}) => {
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

	// The headers are plain: milestones keep the plan's order.
	await expect(table.getByRole('columnheader').getByRole('button')).toHaveCount(0);
	await table.getByRole('button', { name: 'Copy as text' }).click();
	await expect(table.getByText('Copied')).toBeVisible();
	const text = await page.evaluate(() => navigator.clipboard.readText());
	const lines = text.split('\n');
	expect(lines[0]).toBe(
		'Milestone\tAt 100 pulls\tPossible from\tMedian\tMean\t50% by\tGuaranteed from'
	);
	expect(lines.map((l) => l.split('\t')[0])).toEqual([
		'Milestone',
		'Character 1 C0',
		'Character 1 C1'
	]);
});

test('the furthest milestone reached adds up to 100%', async ({ page }) => {
	await twoCopies(page, 150);
	const fig = results(page).getByRole('figure', { name: 'Furthest milestone reached' });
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

test('the furthest milestone reached tells the two weapons of an objective apart', async ({
	page
}) => {
	await open(page);
	await weaponPlan(page, 100);
	const fig = results(page).getByRole('figure', { name: 'Furthest milestone reached' });
	const items = fig.getByRole('listitem');
	await expect(items).toContainText([
		'No milestone yet',
		'Only Splendor R1',
		'Only Uraku R1',
		'Splendor + Uraku'
	]);
	const values = await items.locator('strong').allTextContents();
	const sum = values.reduce((a, v) => a + Number(v.replace(/[^\d.]/g, '')), 0);
	expect(Math.abs(sum - 100)).toBeLessThanOrEqual(0.03);
	// Pointing at one marks that weapon's milestone.
	await items.nth(1).hover();
	await expect(row(page, 'Splendor R1')).toHaveClass(/bg-sunken/);
	await expect(row(page, 'Uraku R1')).not.toHaveClass(/bg-sunken/);
});

test('the phone budget bar slides the pull count shown', async ({ page }) => {
	await open(page);
	const bar = page.getByRole('region', { name: 'Quick budget' });
	await expect(bar).toBeHidden(); // desktop: the chart's gold line does this
	await page.setViewportSize({ width: 390, height: 800 });
	await expect(bar).toBeVisible();
	// The charts follow the new width a frame or so later (ResizeObserver).
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	// Until the first result the slider runs to 100, which would clamp the 150 below.
	await expect(heading(page)).toHaveText('At 100 pulls, your budget');
	const slider = bar.getByRole('slider', { name: 'Show the results at a number of pulls' });
	const slide = (n: number) =>
		slider.evaluate((el: HTMLInputElement, v) => {
			el.value = String(v);
			el.dispatchEvent(new Event('input', { bubbles: true }));
		}, n);
	await slide(150);
	await expect(heading(page)).toHaveText('At 150 pulls');
	await expect(bar).toContainText('150 pulls');
	await showInputs(page, 'Budget');
	await expect(pulls(page)).toHaveValue('100');
	await bar.getByRole('button', { name: 'Reset to your budget' }).click();
	await expect(heading(page)).toHaveText('At 100 pulls, your budget');
	await expect(bar.getByRole('button', { name: 'Reset to your budget' })).toHaveCount(0);

	// So does a currency budget.
	await page.getByRole('tab', { name: 'From currency' }).click();
	await page.getByRole('spinbutton', { name: 'Intertwined Fates' }).fill('90');
	await slide(120);
	await expect(heading(page)).toHaveText('At 120 pulls');
});

test('the phone bar holds still as the count changes, and reaches any count shown', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 800 });
	await twoCopies(page, 99);
	const bar = page.getByRole('region', { name: 'Quick budget' });
	const slider = bar.getByRole('slider', { name: 'Show the results at a number of pulls' });
	const before = await slider.boundingBox();
	await slider.focus();
	await page.keyboard.press('ArrowRight'); // a third digit
	await expect(heading(page)).toHaveText('At 100 pulls');
	await expect(bar).toContainText('100 pulls');
	expect(await slider.boundingBox()).toEqual(before);
	await bar.getByRole('button', { name: 'Reset to your budget' }).click();
	await expect(heading(page)).toHaveText('At 99 pulls, your budget');
	expect(await slider.boundingBox()).toEqual(before);

	// A count past a shortened plan's range stays on the slider, as on the charts.
	await goldLine(page).focus();
	await page.keyboard.press('End'); // C1's last guarantee
	await expect(heading(page)).toHaveText('At 360 pulls');
	await showInputs(page, 'Objectives');
	await page.getByRole('combobox', { name: 'Target' }).selectOption('C0');
	await expect(row(page, 'Character 1 C1')).toHaveCount(0);
	await expect(heading(page)).toHaveText('At 360 pulls');
	await expect(slider).toHaveAttribute('max', '360');
	await expect(slider).toHaveValue('360');
	await slider.focus();
	await page.keyboard.press('ArrowLeft');
	await expect(heading(page)).toHaveText('At 359 pulls');
});

test('the input tabs keep edits and selection across the ultrawide breakpoint', async ({
	page
}) => {
	await page.setViewportSize({ width: 360, height: 800 });
	await open(page);
	const tabs = page.getByRole('tablist', { name: 'Plan inputs' });
	const tab = (name: string) => tabs.getByRole('tab', { name });
	const sectionHeading = (name: string) => page.getByRole('heading', { name, exact: true });
	const character = page.getByRole('textbox', { name: 'Character', exact: true });
	const pity = page.getByRole('spinbutton', { name: 'Pity' });
	await expect(tabs.getByRole('tab')).toHaveText(['Objectives', 'Starting state', 'Budget']);
	await expect(tab('Objectives')).toHaveAttribute('aria-selected', 'true');
	await expect(sectionHeading('Objectives')).toBeHidden();
	await expect(sectionHeading('Also count a 4★')).toBeVisible();
	await expect(page.getByRole('tabpanel')).toHaveCount(1);
	await character.fill('Furina');
	await tab('Objectives').press('ArrowRight');
	await expect(tab('Starting state')).toBeFocused();
	await expect(sectionHeading('Starting state')).toBeHidden();
	await expect(page.getByRole('tabpanel', { name: 'Starting state' })).toBeVisible();
	await expect(character).toBeHidden();
	await pity.fill('25');
	await tab('Starting state').press('End');
	await expect(tab('Budget')).toBeFocused();
	await expect(sectionHeading('Budget')).toBeHidden();
	await expect(pity).toBeHidden();
	await pulls(page).fill('120');
	await expect(heading(page)).toHaveText('At 120 pulls, your budget');

	await page.setViewportSize({ width: 2048, height: 1100 });
	await expect(tabs).toHaveCount(0);
	for (const name of ['Objectives', 'Starting state', 'Budget'])
		await expect(sectionHeading(name)).toBeVisible();
	await expect(character).toHaveValue('Furina');
	await expect(pity).toHaveValue('25');
	await expect(pulls(page)).toHaveValue('120');

	await page.setViewportSize({ width: 2047, height: 1100 });
	await expect(tab('Budget')).toHaveAttribute('aria-selected', 'true');
	await expect(pulls(page)).toHaveValue('120');
	await tab('Budget').press('ArrowRight');
	await expect(tab('Objectives')).toBeFocused();
	await expect(character).toHaveValue('Furina');
	await expect(pulls(page)).toBeHidden();
});

test('the curves fill the column beside a taller panel, up to as tall as they are wide', async ({
	page
}) => {
	await page.setViewportSize({ width: 1600, height: 900 });
	await open(page);
	const fig = curves(page);
	const plot = fig.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	const table = page.getByRole('region', { name: 'All milestones' });
	const box = async (l: Locator) => (await l.boundingBox())!;
	const bottom = async (l: Locator) => {
		const b = await box(l);
		return b.y + b.height;
	};
	/** How far the left column runs past the right one. */
	const gap = async () => (await bottom(table)) - (await bottom(neededFig(page)));
	const target = page.getByRole('combobox', { name: 'Target' });

	// One C6: a little taller than the charts, which grow to end level with it.
	await target.selectOption('C6');
	await expect(row(page, 'Character 1 C6')).toBeVisible();
	await expect.poll(async () => Math.abs(await gap())).toBeLessThan(1);
	const filled = await box(plot);
	expect(filled.height).toBeGreaterThan(300);
	expect(filled.height).toBeLessThan(filled.width);

	// Four: far taller. The plot stops at a square, and its card with it (no blank space inside).
	for (let i = 1; i < 4; i++) {
		await page.getByRole('button', { name: '+ Character' }).click();
		await target.nth(i).selectOption('C6');
	}
	await expect(row(page, 'Character 4 C6')).toBeVisible();
	await expect
		.poll(async () => {
			const b = await box(plot);
			return Math.abs(b.height - b.width);
		})
		.toBeLessThan(1);
	expect(await gap()).toBeGreaterThan(500);
	// Between the two figures: the first card's padding and border, the gap, the second's.
	expect((await box(neededFig(page))).y - (await bottom(fig))).toBeCloseTo(17 + 24 + 17, 0);
});

test('an ultrawide screen centers the whole planner with room on both sides', async ({ page }) => {
	await page.setViewportSize({ width: 3440, height: 1300 });
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await expect(page.getByRole('region', { name: 'All milestones' })).toContainText('Weapon 2 R1');
	const { height, width } = await page.evaluate(() => ({
		height: document.documentElement.scrollHeight,
		width: document.documentElement.scrollWidth
	}));
	expect(width).toBe(3440);
	expect(height).toBeLessThanOrEqual(1300);
	const main = (await page.getByRole('main').boundingBox())!;
	expect(main.width).toBeLessThanOrEqual(2560);
	expect(main.x).toBe((width - main.width) / 2);
});

test('budget milestones stay in one column until the list needs more space', async ({ page }) => {
	await page.setViewportSize({ width: 3440, height: 1440 });
	await open(page);
	const add = page.getByRole('button', { name: '+ Character' });
	await add.click();
	await add.click();
	const milestones = results(page).locator('[data-milestone]');
	const columns = () =>
		milestones.evaluateAll((rows) => new Set(rows.map((r) => r.getBoundingClientRect().x)).size);
	await expect(milestones).toHaveCount(3);
	expect(await columns()).toBe(1);

	const target = page.getByRole('combobox', { name: 'Target' }).first();
	await target.selectOption('C3');
	await expect(milestones).toHaveCount(6);
	expect(await columns()).toBe(1);
	await page.setViewportSize({ width: 3440, height: 900 });
	expect(await columns()).toBe(2);

	await page.setViewportSize({ width: 3440, height: 1440 });
	await target.selectOption('C5');
	await expect(milestones).toHaveCount(8);
	expect(await columns()).toBe(2);
	await page.setViewportSize({ width: 390, height: 844 });
	expect(await columns()).toBe(1);
});

test('pointing at a milestone marks it in every view', async ({ page }) => {
	await twoCopies(page, 150);
	await showInputs(page, 'Objectives');
	const id = await row(page, 'Character 1 C1').getAttribute('data-milestone');
	const marked = async () => {
		await expect(row(page, 'Character 1 C1')).toHaveClass(/bg-sunken/);
		await expect(row(page, 'Character 1 C0')).not.toHaveClass(/bg-sunken/);
		await expect(
			results(page)
				.getByRole('figure', { name: 'Furthest milestone reached' })
				.getByRole('listitem')
		).toHaveClass([/^(?!.*bg-sunken)/, /^(?!.*bg-sunken)/, /bg-sunken/]);
		await expect(curves(page).getByRole('button', { name: 'Character 1 C1' })).toHaveClass(
			/bg-sunken/
		);
		await expect(curves(page).locator('svg g.series[opacity="0.2"] path')).toHaveCount(1);
		await expect(
			page.getByRole('region', { name: 'All milestones' }).getByRole('row', { name: /C1/ })
		).toHaveClass(/bg-sunken/);
		await expect(chip).toHaveClass(/bg-surface/);
	};
	const chip = page
		.getByRole('list', { name: 'Milestones' })
		.getByRole('listitem')
		.filter({ hasText: 'C1' });
	expect(id).toMatch(/#2$/);

	// From the table, from the objective card's chip, from the panel itself.
	await page
		.getByRole('region', { name: 'All milestones' })
		.getByRole('row', { name: /C1/ })
		.hover();
	await marked();
	await chip.hover();
	await marked();
	await row(page, 'Character 1 C1').hover();
	await marked();
	await page.mouse.move(0, 0);
	await expect(row(page, 'Character 1 C1')).not.toHaveClass(/bg-sunken/);
	await expect(curves(page).locator('svg g.series[opacity="0.2"] path')).toHaveCount(0);
});

test('Starglitter mode counts refunds, in fates, and follows the slider', async ({ page }) => {
	await open(page);
	const chance = async () =>
		Number((await row(page, 'Character 1 C0').innerText()).match(/[\d.]+(?=%)/)![0]);
	await showInputs(page, 'Budget');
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

test('Starglitter uses the entered 4★ start and featured levels, including in a share link', async ({
	page
}) => {
	await open(page);
	await showInputs(page, 'Budget');
	await pulls(page).fill('1');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await page.getByRole('slider', { name: 'Other characters already at C6' }).fill('1');
	await showInputs(page, 'Starting state');
	await page.getByRole('spinbutton', { name: 'Pity', exact: true }).fill('73');
	await page.getByRole('switch', { name: 'Next 5★ guaranteed featured' }).check({ force: true });
	const chance = row(page, 'Character 1 C0');
	await expect(chance).toContainText('7.75%');
	await page.getByRole('switch', { name: 'Enter my 4★ pity' }).check({ force: true });
	await page.getByRole('spinbutton', { name: '4★ pity' }).fill('9');
	await expect(chance).toContainText('13.67%');
	await page.getByRole('switch', { name: 'Next 4★ guaranteed featured' }).check({ force: true });
	await expect(chance).toContainText('18.83%');

	await showInputs(page, 'Objectives');
	const summary = page.getByText('Featured 4★ constellations', { exact: false });
	await expect(summary).toContainText('Slider · 3 of 3 at C6');
	await summary.click();
	await page.getByRole('combobox', { name: 'Featured 4★ 1' }).selectOption({ label: 'Not owned' });
	await page.getByRole('combobox', { name: 'Featured 4★ 2' }).selectOption({ label: 'C2' });
	await expect(summary).toContainText('Not owned · C2 · C6');
	await expect(chance).toContainText('10.59%');
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const url = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	const other = await page.context().newPage();
	await other.goto(url);
	await expect(row(other, 'Character 1 C0')).toContainText('10.59%');
	await expect(other.getByText('Not owned · C2 · C6')).toBeVisible();
	await other.close();
	await page.getByRole('button', { name: 'Use the C6 slider' }).click();
	await expect(summary).toContainText('Slider · 3 of 3 at C6');
	await expect(chance).toContainText('18.83%');
});

test('a weapon first on a phase can pull an unowned 4★ instead of funding the next fate', async ({
	page
}) => {
	const plan = {
		v: 1,
		start: { weapon: { pity: 75, fourStar: { known: true, pity: 8 } } },
		objectives: [
			{ kind: 'weapon', id: 'w', banner: { fatePoints: 1, charted: 'primary' } },
			{ kind: 'character', id: 'c', phaseJoined: true, featured4: [-1, -1, -1] }
		],
		budget: {
			parts: [{ mode: 'currency', currency: { amounts: { fates: 1, starglitter: 3 } } }],
			starglitter: { on: true, maxedShare: 1 }
		}
	};
	await page.goto('/#p=' + Buffer.from(JSON.stringify(plan)).toString('base64url'));
	const r1 = row(page, 'Weapon 1 R1');
	await expect(r1).toContainText('99.98%');
	await expect(r1).not.toContainText('Guaranteed');
	await page.getByRole('button', { name: 'Split phase between Weapon 1 and Character 2' }).click();
	await expect(r1).toContainText('> 99.99%');
	await expect(r1).not.toContainText('Guaranteed');
	await page.getByRole('button', { name: 'Same phase: Weapon 1 and Character 2' }).click();
	await expect(r1).toContainText('99.98%');
	await page.getByText('Featured 4★ constellations').click();
	await page.getByRole('button', { name: 'Use the C6 slider' }).click();
	await expect(r1).toContainText('Guaranteed');
});

test('reopening a migrated phase keeps hidden levels when it is split again', async ({ page }) => {
	const old = {
		v: 1,
		objectives: [
			{ kind: 'character', id: 'a' },
			{ kind: 'weapon', id: 'w' },
			{ kind: 'character', id: 'b', samePhase: true }
		],
		budget: { starglitter: { on: true, maxedShare: 1 } }
	};
	await page.goto('/#p=' + Buffer.from(JSON.stringify(old)).toString('base64url'));
	await expect(page.getByText('Phase 1: objectives 1 to 3')).toBeVisible();
	const split = page.getByRole('button', { name: 'Split phase between Weapon 2 and Character 3' });
	await split.click();
	const levels = page.getByText('Featured 4★ constellations').last();
	await levels.click();
	await page.getByRole('combobox', { name: 'Featured 4★ 1' }).selectOption({ label: 'C2' });
	await page.getByRole('button', { name: 'Same phase: Weapon 2 and Character 3' }).click();
	await page.getByRole('button', { name: 'Copy share link' }).click();
	await page.goto(await page.getByRole('textbox', { name: 'Share link' }).inputValue());
	await expect(page).not.toHaveURL(/#p=/);
	await page.reload();
	await expect(page.getByRole('button', { name: 'Restore my plan' })).toHaveCount(0);
	await split.click();
	await expect(levels).toContainText('C2 · C6 · C6');
});

test('character cards on one phase share their featured 4★s', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ Character' }).click();
	const join = page.getByRole('button', { name: 'Same phase: Character 1 and Character 2' });
	const split = page.getByRole('button', {
		name: 'Split phase between Character 1 and Character 2'
	});
	const frame = page.getByText('Phase 1: objectives 1 to 2');
	// Nothing reads the phases without Starglitter mode or a tracked 4★.
	await expect(join).toHaveCount(0);
	await showInputs(page, 'Budget');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await page.getByRole('slider', { name: 'Other characters already at C6' }).fill('0');
	await page.getByRole('spinbutton', { name: 'Total fates' }).fill('150');
	await expect(results(page)).toContainText('150 fates');
	// The heading follows the input at once; the chances wait for the slider's result too.
	await expect(page.locator('#results-panel')).not.toHaveAttribute('aria-busy', 'true');
	const chance = async () =>
		Number((await row(page, 'Character 2 C0').innerText()).match(/[\d.]+(?=%)/)![0]);
	const apart = await chance();
	// The first card's own copies of the featured three pay more on the second: its chance rises.
	await showInputs(page, 'Objectives');
	await expect(frame).toHaveCount(0);
	await join.click();
	await expect(split).toBeFocused();
	await expect(frame).toBeVisible();
	await expect(page.getByText('Featured 4★ constellations')).toHaveCount(1);
	await expect(
		page.getByText('Shares featured 4★s and their constellations with card 1.')
	).toBeVisible();
	await expect.poll(chance).toBeGreaterThan(apart);
	const linked = await chance();

	// Saved, and carried by a share link.
	await page.waitForTimeout(400); // autosave debounce
	await page.reload();
	await expect(split).toBeVisible();
	await expect.poll(chance).toBe(linked);
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const url = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	const other = await page.context().newPage();
	await other.goto(url);
	await expect(results(other)).toBeVisible();
	await expect(
		other.getByRole('button', { name: 'Split phase between Character 1 and Character 2' })
	).toBeVisible();
	await other.close();

	// Off Starglitter mode, a tracked 4★ reads them: its role there is card 1's.
	await showInputs(page, 'Budget');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.uncheck({ force: true });
	await showInputs(page, 'Objectives');
	await expect(split).toHaveCount(0);
	await expect(frame).toHaveCount(0);
	await page.getByRole('button', { name: '+ 4★' }).click();
	await expect(split).toBeVisible();
	const fourStars = page.getByRole('region', { name: 'Also count a 4★' });
	await expect(
		fourStars.getByRole('group', { name: '2. Character 2 · Character Event' })
	).toHaveCount(0);
	await expect(fourStars.getByText('Featured, as on card 1: the same phase')).toBeVisible();
	await split.click();
	await expect(join).toBeFocused();
	await expect(
		fourStars
			.getByRole('group', { name: '2. Character 2 · Character Event' })
			.getByRole('radio', { name: 'Off-banner' })
	).toBeChecked();
});

test('a card moved with the buttons stays on its phase, and joins the one it lands inside', async ({
	page
}) => {
	await open(page);
	for (const name of ['B', 'C']) {
		await page.getByRole('button', { name: '+ Character' }).click();
		await page.getByRole('textbox', { name: 'Character', exact: true }).last().fill(name);
	}
	await page.getByRole('textbox', { name: 'Character', exact: true }).first().fill('A');
	await page.getByRole('button', { name: '+ 4★' }).click();
	const gaps = () =>
		page
			.getByRole('button', { name: /^(Same phase|Split phase)/ })
			.evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
	await page.getByRole('button', { name: 'Same phase: A and B' }).click();
	expect(await gaps()).toEqual(['Split phase between A and B', 'Same phase: B and C']);
	// C lands inside the phase of A and B, and stays on it up to the top.
	await page.getByRole('button', { name: 'Move C up' }).click();
	await expect.poll(gaps).toEqual(['Split phase between A and C', 'Split phase between C and B']);
	await page.getByRole('button', { name: 'Move C up' }).click();
	await expect.poll(gaps).toEqual(['Split phase between C and A', 'Split phase between A and B']);
	await expect(page.getByText('Phase 1: objectives 1 to 3')).toBeVisible();
	// Past its last card, B leaves it.
	await page.getByRole('button', { name: 'Remove C' }).click();
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: 'Move B down' }).click();
	await expect.poll(gaps).toEqual(['Same phase: A and Weapon 2', 'Same phase: Weapon 2 and B']);
});

test('dragging an objective leaves its phase frame in place and passes over the split button', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 1100 });
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	await page.getByRole('button', { name: 'Same phase: Character 1 and Weapon 2' }).click();
	const header = page.getByRole('button', { name: 'Drag to reorder phase 1' });
	const split = page.getByRole('button', { name: /^Split phase/ });
	const cards = page.locator('[data-card]');
	const frameBottom = () =>
		page
			.locator('[data-objective]')
			.last()
			.evaluate((el) => el.getBoundingClientRect().bottom);
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const phaseTop = (await header.boundingBox())!.y;
	const phaseBottom = await frameBottom();
	const gap = (await split.boundingBox())!;
	const a = (await cards.first().boundingBox())!;
	const b = (await cards.last().boundingBox())!;
	const handle = page.getByRole('button', { name: 'Drag to reorder Character 1' });
	const h = (await handle.boundingBox())!;
	const [x, y] = [h.x + h.width / 2, h.y + h.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y + 60);
	expect((await handle.boundingBox())!.y).toBeCloseTo(h.y + 60, 0);
	expect((await header.boundingBox())!.y).toBeCloseTo(phaseTop, 0);
	expect(
		await cards
			.first()
			.evaluate(
				(card, { x, y, width, height }) =>
					card.contains(document.elementFromPoint(x + width / 2, y + height / 2)),
				gap
			)
	).toBe(true);

	// The taller weapon card fills the first slot. Only the join changes position.
	await page.mouse.move(x, y + b.y + b.height / 2 - (a.y + a.height) + 30, { steps: 5 });
	await page.waitForFunction(() => document.getAnimations().length === 0);
	expect((await header.boundingBox())!.y).toBeCloseTo(phaseTop, 0);
	expect(await frameBottom()).toBeCloseTo(phaseBottom, 0);
	expect((await cards.last().boundingBox())!.y).toBeCloseTo(a.y, 0);
	expect((await split.boundingBox())!.y).toBeCloseTo(gap.y + b.height - a.height, 0);
	await page.mouse.up();
	await expect(
		page.getByRole('button', { name: 'Split phase between Weapon 1 and Character 2' })
	).toBeVisible();
});

test('joining or splitting another phase from the keyboard cancels a phase drag', async ({
	page
}) => {
	await page.setViewportSize({ width: 1280, height: 1600 });
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await open(page);
	const errors: Error[] = [];
	page.on('pageerror', (e) => errors.push(e));
	for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '+ Character' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	const gaps = page.locator('[data-gap]');
	await gaps.last().click();
	await gaps.first().click();
	await expect(gaps.first()).toHaveAccessibleName(/^Split phase/);
	const order = () =>
		page
			.locator('[data-objective]')
			.evaluateAll((cards) => cards.map((el) => el.getAttribute('data-objective')));
	const before = await order();
	// Splitting 1–2 renumbers the dragged phase. Joining again removes its old index.
	for (const phase of [2, 3]) {
		await expect(gaps.first()).toBeFocused();
		await page.waitForFunction(() => document.getAnimations().length === 0);
		const handle = page.getByRole('button', { name: `Drag to reorder phase ${phase}` });
		const h = (await handle.boundingBox())!;
		const [x, y] = [h.x + h.width / 2, h.y + h.height / 2];
		await page.mouse.move(x, y);
		await page.mouse.down();
		await page.mouse.move(x, 100, { steps: 4 });
		expect((await handle.boundingBox())!.y).toBeLessThan(h.y);
		await gaps.first().press('Enter');
		await expect(gaps.first()).toHaveAccessibleName(phase === 2 ? /^Same phase/ : /^Split phase/);
		await page.mouse.up();
		expect(await order()).toEqual(before);
		expect(errors).toEqual([]);
	}
});

test('a phase is numbered among all phases, and moves as a whole by its buttons or its handle', async ({
	page
}) => {
	await open(page);
	for (const name of ['B', 'C']) {
		await page.getByRole('button', { name: '+ Character' }).click();
		await page.getByRole('textbox', { name: 'Character', exact: true }).last().fill(name);
	}
	await page.getByRole('textbox', { name: 'Character', exact: true }).first().fill('A');
	await page.getByRole('button', { name: '+ 4★' }).click();
	await page.getByRole('button', { name: 'Same phase: B and C' }).click();
	const names = () =>
		page
			.getByRole('textbox', { name: 'Character', exact: true })
			.evaluateAll((els) => els.map((e) => (e as HTMLInputElement).value));
	// A alone is phase 1, so B and C are phase 2.
	await expect(page.getByText('Phase 2: objectives 2 to 3')).toBeVisible();

	// ↑ takes the phase past A, the focus staying on its buttons.
	await page.getByRole('button', { name: 'Move phase 2 up' }).click();
	await expect.poll(names).toEqual(['B', 'C', 'A']);
	await expect(page.getByRole('button', { name: 'Move phase 1 down' })).toBeFocused();
	await expect(page.getByText('Phase 1: objectives 1 to 2')).toBeVisible();

	// Its handle drags it, both cards together, back below A.
	await page.waitForFunction(() => document.getAnimations().length === 0);
	const cards = page.locator('[data-objective]');
	const h = (await page.getByRole('button', { name: 'Drag to reorder phase 1' }).boundingBox())!;
	const c = (await cards.nth(1).boundingBox())!;
	const a = (await cards.nth(2).boundingBox())!;
	const [x, y] = [h.x + h.width / 2, h.y + h.height / 2];
	await page.mouse.move(x, y);
	await page.mouse.down();
	await page.mouse.move(x, y + a.y + a.height / 2 - (c.y + c.height) + 10, { steps: 8 });
	await page.mouse.up();
	await expect.poll(names).toEqual(['A', 'B', 'C']);
	await expect(page.getByText('Phase 2: objectives 2 to 3')).toBeVisible();
	await expect(page.getByRole('button', { name: 'Split phase between B and C' })).toBeVisible();
});

test('Starglitter mode takes newer Event pools under Advanced', async ({ page }) => {
	await open(page);
	const chance = async () =>
		Number((await row(page, 'Character 1 C0').innerText()).match(/[\d.]+(?=%)/)![0]);
	await showInputs(page, 'Budget');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await page.getByRole('slider', { name: 'Other characters already at C6' }).fill('0.5');
	await page.getByRole('spinbutton', { name: 'Total fates' }).fill('130');
	await expect(results(page)).toContainText('130 fates');
	const before = await chance();
	await page.getByText('Advanced: Event pools').click();
	const fours = page.getByRole('spinbutton', { name: '4★ characters', exact: true });
	const standard = page.getByRole('spinbutton', { name: 'Standard 5★ characters', exact: true });
	await expect(fours).toHaveValue('49');
	await expect(standard).toHaveValue('8');
	await expect(page.getByText('custom pools')).toHaveCount(0);

	// Half of 9 standard 5★s rounds to 5 at C6, not 4 of 8: a lost 50/50 pays 25 more often.
	await standard.fill('9');
	await expect(page.getByText('custom pools')).toBeVisible();
	await expect.poll(chance).toBeGreaterThan(before);
	// Back at the defaults, the plan follows them again.
	await standard.fill('8');
	await expect(page.getByText('custom pools')).toHaveCount(0);
	await expect.poll(chance).toBe(before);
	await standard.fill('9');
	await expect(page.getByText('custom pools')).toBeVisible();
	await fours.fill('39');
	await expect(fours).toHaveAttribute('aria-invalid', 'true');
	await expect(
		page.getByText('4★ characters must be a whole number from 40 to 99.').first()
	).toBeVisible();

	await page.getByRole('button', { name: 'Reset to the defaults' }).click();
	await expect(standard).toHaveValue('8');
	await expect(fours).toHaveValue('49');
	await expect(page.getByText('custom pools')).toHaveCount(0);
	await expect.poll(chance).toBe(before);
});
