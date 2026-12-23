// Tracked 4★s (phase 9, PLAN.md §1.8, §2.11, §4.2–§4.4): the cards, their roles, the 4★ starts and
// pools, and the results' 4★ tab: expected copies and copy milestones in the panel, the charts and the
// table.
import { expect, test, type Locator, type Page } from '@playwright/test';
import { showInputs } from './inputTabs';

const pulls = (page: Page) => page.getByRole('spinbutton', { name: 'Total pulls' });
const results = (page: Page) => page.getByRole('region', { name: /^At / });
const fourStars = (page: Page) => page.getByRole('region', { name: 'Also count a 4★' });
/** A tracked 4★'s role on an objective, a group named after the objective. */
const roleOf = (page: Page, objective: string, role: string) =>
	fourStars(page).getByRole('group', { name: objective }).getByRole('radio', { name: role });
/** A tracked 4★'s part of the budget panel, on the 4★ tab. */
const copiesOf = (page: Page, name: string) =>
	results(page).locator('[data-four-star]').filter({ hasText: name });
const copiesTab = (page: Page) => page.getByRole('tab', { name: '4★ copies' });
/** The 4★ tab's table, and its expected-copies table. */
const table4 = (page: Page) => page.getByRole('region', { name: 'All 4★ milestones' });
const expectedTable = (page: Page) => table4(page).getByRole('table', { name: 'Expected copies' });
/** How far apart two shown copies may be: the rounding of two decimals, or of 2 figures below 0.1. */
const shown = (x: number) => (x < 0.1 ? 0.002 : 0.011);
/** The numbers in a row's text, in order. */
const numbers = async (text: Promise<string>) =>
	[...(await text).matchAll(/\d+(?:\.\d+)?/g)].map((m) => Number(m[0]));

const heading = (page: Page) => results(page).getByRole('heading', { level: 2 });
const curves4 = (page: Page) =>
	page.getByRole('figure', { name: 'Chance of reaching each 4★ milestone' });
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

async function drag(page: Page, from: Locator, dx: number) {
	await from.scrollIntoViewIfNeeded();
	const b = (await from.boundingBox())!;
	await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
	await page.mouse.down();
	await page.mouse.move(b.x + b.width / 2 + dx, b.y + b.height / 2, { steps: 8 });
	await page.mouse.up();
}

async function open(page: Page) {
	await page.goto('/');
	await expect(results(page)).toBeVisible();
}

test('a tracked 4★ shows its expected copies at the gold line and by plan end', async ({
	page
}) => {
	await open(page);
	await showInputs(page, 'Starting state');
	await page
		.getByRole('group', { name: 'Capturing Radiance counter' })
		.getByText('1', { exact: true })
		.click();
	await expect(page.getByRole('switch', { name: 'Enter my 4★ pity' })).toHaveCount(0);
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Xiangling');
	await copiesTab(page).click();
	const item = copiesOf(page, 'Xiangling');

	// From pity 0, 4★ state unknown: the long-run rate (2.889% a pull) × E[pulls] (§1.8).
	await showInputs(page, 'Budget');
	await pulls(page).fill('1000');
	await expect(item).toContainText('2.70 expected copies (2.70 by plan end)');
	await pulls(page).fill('60');
	await expect(item).toContainText(
		/^Xiangling\s+1\.\d\d\s+expected\s+copies\s+\(2\.70 by plan end\)/
	);
	await item.getByText('By objective, by plan end').click();
	await expect(item).toContainText('Character 1 (featured)');

	// A 4★ due and guaranteed featured on the first pull.
	await showInputs(page, 'Starting state');
	await page.getByRole('switch', { name: 'Enter my 4★ pity' }).first().check({ force: true });
	await page.getByRole('spinbutton', { name: '4★ pity' }).fill('9');
	await page.getByRole('switch', { name: 'Next 4★ guaranteed featured' }).check({ force: true });
	await expect(item).toContainText('(2.87 by plan end)');
	await expect(table4(page).getByRole('columnheader', { name: 'At 60 pulls' })).toHaveCount(2);
	await expect(expectedTable(page).getByRole('row', { name: /^Xiangling/ })).toContainText('2.87');

	await showInputs(page, 'Objectives');
	await page
		.getByRole('group', { name: '1. Character 1 · Character Event' })
		.getByText('None')
		.click();
	await expect(item).toContainText('0 expected copies (0 by plan end)');
	await expect(item).toContainText('The plan’s pulls can’t give a copy.');
	await expect(item.locator('[data-milestone]')).toHaveCount(0);
	await page.getByRole('button', { name: 'Remove Xiangling' }).click();
	await expect(results(page).locator('[data-four-star]')).toHaveCount(0);
	await expect(page.getByRole('tablist', { name: 'Results' })).toHaveCount(0);
	await expect(page.getByRole('region', { name: 'All milestones' })).toBeVisible();
	await showInputs(page, 'Starting state');
	await expect(page.getByRole('switch', { name: 'Enter my 4★ pity' })).toHaveCount(0);
});

test('4★ roles follow the type, the weapon pool, the featured count and "New this version"', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	const C = '1. Character 1 · Character Event';
	const W = '2. Weapon 2 · Weapon Event';
	await expect(roleOf(page, C, 'Featured')).toBeChecked();
	await expect(roleOf(page, W, 'Off-banner')).toBeChecked();
	// A Weapon Event Wish never features a character, so its row doesn't offer it.
	await expect(roleOf(page, W, 'Featured')).toHaveCount(0);
	// A character in its debut version, then back.
	const debut = fourStars(page).getByRole('button', { name: 'New this version' });
	const pool = fourStars(page).getByRole('group', { name: 'Weapon pool' });
	await expect(pool).toHaveCount(0);
	await debut.click();
	await expect(roleOf(page, W, 'None')).toBeChecked();

	// Another type is another item: the defaults follow it.
	await fourStars(page)
		.getByRole('group', { name: 'Type of 4★ character 1' })
		.getByText('Weapon')
		.click();
	await expect(roleOf(page, W, 'Featured')).toBeChecked();
	await expect(debut).toHaveCount(0);

	// A standard weapon always drops off-banner and a limited one, the default, never, on every card
	// alike. A Character Event Wish leaves a weapon no choice: text for one, no row for the other.
	const row = (card: string) =>
		fourStars(page)
			.locator('li[data-four-star]')
			.first()
			.getByRole('listitem')
			.filter({ hasText: card });
	const D = '3. Character 3 · Character Event';
	await page.getByRole('button', { name: '+ Character' }).click();
	await expect(pool.getByRole('radio', { name: 'Limited' })).toBeChecked();
	await expect(row(W)).toBeVisible();
	for (const card of [C, D]) await expect(row(card)).toHaveCount(0);
	await expect(roleOf(page, W, 'Off-banner')).toHaveCount(0);
	await fourStars(page).getByRole('group', { name: W }).getByText('None').click();
	await expect(roleOf(page, W, 'None')).toBeChecked();
	await pool.getByText('Standard').click();
	await expect(roleOf(page, W, 'Off-banner')).toBeChecked();
	await expect(roleOf(page, W, 'None')).toHaveCount(0);
	for (const card of [C, D]) {
		await expect(row(card)).toContainText('Off-banner');
		await expect(row(card).getByRole('radio')).toHaveCount(0);
	}
	// With no wish left that can give a limited weapon, the card says which would.
	const nowhere = fourStars(page).getByText('A limited weapon comes only from');
	await pool.getByText('Limited').click();
	await expect(nowhere).toHaveCount(0);
	await page.getByRole('button', { name: 'Remove Weapon 2' }).click();
	await expect(nowhere).toBeVisible();
	await page.getByRole('button', { name: 'Remove Character 2' }).click();

	// Four characters featured on a banner that features three.
	for (let i = 0; i < 4; i++) await page.getByRole('button', { name: '+ 4★' }).click();
	const message = 'A Character Event Wish features 3 4★ characters, and 4 are featured here.';
	await expect(fourStars(page).getByText(message)).toBeVisible();
	await expect(results(page).getByRole('alert')).toContainText(message);
	await fourStars(page)
		.locator('li[data-four-star]')
		.last()
		.getByRole('group', { name: C })
		.getByText('Off-banner')
		.click();
	await expect(fourStars(page).getByText(message)).toHaveCount(0);
	await copiesTab(page).click();
	await expect(copiesOf(page, '4★ character 5')).toContainText('expected copies');

	for (let i = 0; i < 3; i++) await page.getByRole('button', { name: '+ 4★' }).click();
	await expect(page.getByRole('button', { name: '+ 4★' })).toBeDisabled();
	await expect(fourStars(page).getByText('Up to 8 4★s.')).toBeVisible();
});

test("a 4★ character's None can't follow an Off-banner, nor come two phases after a Featured", async ({
	page
}) => {
	await open(page);
	for (const type of ['+ Character', '+ Character', '+ Weapon', '+ 4★'])
		await page.getByRole('button', { name: type }).click();
	const A = '1. Character 1 · Character Event';
	const B = '2. Character 2 · Character Event';
	const C = '3. Character 3 · Character Event';
	const W = '4. Weapon 4 · Weapon Event';
	const pick = (card: string, role: string) =>
		fourStars(page).getByRole('group', { name: card }).getByText(role).click();
	const never = page.getByTitle('Off-banner on an earlier card, and a 4★ never leaves that pool');
	const late = page.getByTitle('Featured two phases before or earlier, so off-banner by now');

	// Only the first card after Featured can be None: it is Off-banner, so the rest are too.
	await expect(roleOf(page, B, 'None')).toBeEnabled();
	for (const card of [C, W]) {
		await expect(roleOf(page, card, 'Off-banner')).toBeChecked();
		await expect(roleOf(page, card, 'None')).toBeDisabled();
	}
	await expect(never).toHaveCount(2);
	// None there is its debut version's other phase, and the next phase is a new version.
	await pick(B, 'None');
	await expect(roleOf(page, C, 'Off-banner')).toBeChecked();
	await expect(roleOf(page, C, 'None')).toBeDisabled();
	await expect(late).toHaveCount(1);
	await expect(never).toHaveCount(1);
	// Not featured yet, it can stay None; Off-banner on a card settles the ones after it.
	await pick(A, 'None');
	await expect(roleOf(page, C, 'None')).toBeEnabled();
	await expect(roleOf(page, W, 'None')).toBeDisabled();
	await pick(C, 'None');
	await expect(roleOf(page, C, 'None')).toBeChecked();
	await expect(roleOf(page, W, 'None')).toBeEnabled();
	await pick(B, 'Off-banner');
	await expect(roleOf(page, C, 'Off-banner')).toBeChecked();
	await expect(roleOf(page, C, 'None')).toBeDisabled();
	// It can be featured again after that.
	await expect(roleOf(page, C, 'Featured')).toBeEnabled();
	// What was picked comes back with the card before it.
	await pick(B, 'None');
	await expect(roleOf(page, C, 'None')).toBeChecked();
	await pick(A, 'Featured');
	await expect(roleOf(page, C, 'Off-banner')).toBeChecked();
	await pick(A, 'None');
	await expect(roleOf(page, C, 'None')).toBeChecked();

	// One phase is one version: the weapon card joined to a None can't be Off-banner.
	await expect(roleOf(page, W, 'Off-banner')).toBeChecked();
	await page.getByRole('button', { name: 'Same phase: Character 3 and Weapon 4' }).click();
	await expect(roleOf(page, W, 'None')).toBeChecked();
	await expect(roleOf(page, W, 'Off-banner')).toBeDisabled();
	await page.getByRole('button', { name: 'Split phase between Character 3 and Weapon 4' }).click();
	await expect(roleOf(page, W, 'Off-banner')).toBeChecked();
});

test('a 4★ in a Chronicled Wish asks for its list, and the Event pools show outside Starglitter mode', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ Chronicled' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page)
		.getByRole('group', { name: 'Type of 4★ character 1' })
		.getByText('Weapon')
		.click();
	const R = '2. Character 2 · Chronicled Wish';
	const wishWeapons = page.getByRole('spinbutton', { name: '4★ weapons', exact: true });
	const pool = fourStars(page).getByRole('group', { name: 'Weapon pool' });
	// A limited weapon, the default, is in some wishes' lists; a standard one is in all of them.
	await expect(roleOf(page, R, 'None')).toBeChecked();
	await expect(roleOf(page, R, 'In this wish')).toBeEnabled();
	await expect(wishWeapons).toHaveCount(0);
	await fourStars(page).getByRole('group', { name: R }).getByText('In this wish').click();
	await expect(wishWeapons).toHaveValue('23');
	await fourStars(page).getByRole('group', { name: R }).getByText('None').click();
	await pool.getByText('Standard').click();
	await expect(roleOf(page, R, 'In this wish')).toBeChecked();
	await expect(roleOf(page, R, 'None')).toBeDisabled();
	await expect(wishWeapons).toHaveValue('23');

	// Copies by objective scale with one over the pool sizes.
	await showInputs(page, 'Budget');
	await pulls(page).fill('1000');
	await copiesTab(page).click();
	const item = copiesOf(page, '4★ weapon 1');
	await item.getByText('By objective, by plan end').click();
	const byObjective = () =>
		numbers(
			item
				.locator('details li')
				.allInnerTexts()
				.then((t) => t.join(' '))
		);
	await expect(item.locator('details li')).toHaveCount(2);
	await expect(item).toContainText("Character 2 (in the wish's list)");
	const [, offBanner, , inList] = await byObjective();
	await showInputs(page, 'Objectives');
	await wishWeapons.fill('46');
	await expect
		.poll(async () => Math.abs((await byObjective())[3] - inList / 2))
		.toBeLessThanOrEqual(shown(inList / 2));

	await fourStars(page).getByText('Advanced: Event pools').click();
	const standard = page.getByRole('spinbutton', { name: 'Standard 4★ weapons' });
	await expect(standard).toHaveValue('18');
	await expect(page.getByRole('spinbutton', { name: 'Standard 5★ characters' })).toHaveCount(0);
	await standard.fill('9');
	await expect(fourStars(page).getByText('custom pools')).toBeVisible();
	await expect
		.poll(async () => Math.abs((await byObjective())[1] - 2 * offBanner))
		.toBeLessThanOrEqual(shown(2 * offBanner));
	await standard.fill('4');
	await expect(
		page.getByText('Standard 4★ weapons must be a whole number from 5 to 60.').first()
	).toBeVisible();
	await fourStars(page).getByRole('button', { name: 'Reset to the defaults' }).click();
	await expect(standard).toHaveValue('18');

	// Starglitter mode takes the pools into its own settings, the 4★ weapons included.
	await showInputs(page, 'Budget');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await showInputs(page, 'Objectives');
	await expect(fourStars(page).getByText('Advanced: Event pools')).toHaveCount(0);
	await showInputs(page, 'Budget');
	await page.getByText('Advanced: Event pools').click();
	await expect(page.getByRole('spinbutton', { name: 'Standard 5★ characters' })).toBeVisible();
	await expect(standard).toBeVisible();
	await expect(item).toContainText('expected copies by plan end');
});

test('a share link carries the tracked 4★s, their roles and 4★ starts', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Bennett');
	await page.getByRole('group', { name: '2. Weapon 2 · Weapon Event' }).getByText('None').click();
	await showInputs(page, 'Starting state');
	await page.getByRole('switch', { name: 'Enter my 4★ pity' }).nth(1).check({ force: true });
	await page.getByRole('spinbutton', { name: '4★ pity' }).fill('3');
	await copiesTab(page).click();
	await expect(copiesOf(page, 'Bennett')).toContainText('expected copies');
	const copies = /[\d.]+ expected copies \([\d.]+ by plan end\)/;
	const text = (await copiesOf(page, 'Bennett').innerText()).match(copies)![0];

	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.getByRole('textbox', { name: 'Share link' }).inputValue();
	const other = await page.context().newPage();
	await other.goto(link);
	await expect(results(other)).toBeVisible();
	await expect(roleOf(other, '2. Weapon 2 · Weapon Event', 'None')).toBeChecked();
	await showInputs(other, 'Starting state');
	await expect(other.getByRole('spinbutton', { name: '4★ pity' })).toHaveValue('3');
	await copiesTab(other).click();
	await expect(copiesOf(other, 'Bennett')).toContainText(text);
});

test('the 4★ tab charts and tabulates the copy milestones, at the gold line and by plan end', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await showInputs(page, 'Budget');
	await pulls(page).fill('150');
	await expect(page.getByRole('tablist', { name: 'Results' })).toHaveCount(0);
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Xiangling');
	const objectivesTab = page
		.getByRole('tablist', { name: 'Results' })
		.getByRole('tab', { name: 'Objectives' });
	await expect(objectivesTab).toHaveAttribute('aria-selected', 'true');
	// The arrow keys move between the tabs.
	await objectivesTab.focus();
	await page.keyboard.press('ArrowRight');
	await expect(copiesTab(page)).toHaveAttribute('aria-selected', 'true');
	await expect(copiesTab(page)).toBeFocused();

	// C0–C6, each with the same chance in the panel, the table and the curves' readout.
	const item = copiesOf(page, 'Xiangling');
	const milestones = item.locator('[data-milestone]');
	await expect(milestones).toHaveCount(7);
	await expect(milestones.first()).toContainText('Xiangling C0');
	const atBudget = await milestones.first().getByRole('cell').innerText();
	const row = table4(page).getByRole('row', { name: /^Xiangling C0/ });
	await expect(row.getByRole('cell').first()).toHaveText(atBudget);
	const byEnd = await row.getByRole('cell').nth(1).innerText();
	const curves = curves4(page);
	await expect(curves.locator('svg path')).toHaveCount(7);
	const plot = curves.getByRole('slider', { name: 'Read the curves at a number of pulls' });
	await plot.focus();
	await page.keyboard.press('ArrowRight');
	await page.keyboard.press('ArrowLeft');
	await expect(plot).toHaveAttribute(
		'aria-valuetext',
		new RegExp(`^150 pulls: Xiangling C0 ${escape(atBudget)}, Xiangling C1 `)
	);
	// From the plan's end on, the chances stay at the table's "By plan end".
	await page.keyboard.press('End');
	await expect(plot).toHaveAttribute(
		'aria-valuetext',
		new RegExp(`: Xiangling C0 ${escape(byEnd)}, `)
	);
	await page.keyboard.press('Escape');
	// Where Xiangling ends up: no copies, C0 … C6, adding up to 100%.
	const bar = item.getByRole('figure', {
		name: /^Where Xiangling ends up: copies within 150 pulls/
	});
	await expect(bar.getByRole('listitem')).toHaveCount(8);
	const shares = [...(await bar.getByRole('list').innerText()).matchAll(/([\d.]+)%/g)];
	expect(shares).toHaveLength(8);
	expect(Math.abs(shares.reduce((a, m) => a + Number(m[1]), 0) - 100)).toBeLessThan(0.05);

	// Pulls needed for 90%: what the plan's pulls never reach shows a dash.
	const needed = page.getByRole('figure', { name: 'Pulls needed' });
	const list = needed.getByRole('list', { name: 'Pulls for 90% confidence' });
	await expect(list.getByRole('listitem')).toHaveCount(7);
	await expect(list.getByRole('listitem').last()).toHaveText(
		/Xiangling C6:\s+not within the plan’s pulls/
	);

	// The gold line drags here too; the budget line brings it back, and the 5★ tab follows it.
	await expect(heading(page)).toHaveText('At 150 pulls, your budget');
	await drag(page, curves.locator('div.cursor-ew-resize').first(), 100);
	const at = Number((await heading(page).innerText()).match(/\d+/)![0]);
	expect(at).toBeGreaterThan(150);
	await expect(item).toContainText(`copies within ${at} pulls`);
	await objectivesTab.click();
	await expect(heading(page)).toHaveText(`At ${at} pulls`);
	await copiesTab(page).click();
	await curves.locator('div.cursor-pointer').click();
	await expect(heading(page)).toHaveText('At 150 pulls, your budget');

	// A second 4★ adds its own five, ×1–×5.
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page)
		.getByRole('group', { name: 'Type of 4★ character 2' })
		.getByText('Weapon')
		.click();
	await expect(copiesOf(page, '4★ weapon 2').locator('[data-milestone]')).toHaveCount(5);
	await expect(curves.locator('svg path')).toHaveCount(12);
	await expect(table4(page).getByRole('row', { name: /^4★ weapon 2 ×5/ })).toBeVisible();

	// Starglitter mode's budget is in fates: the copies are read at the plan's end, without charts.
	await showInputs(page, 'Budget');
	await page
		.getByRole('switch', { name: 'Count Starglitter from these pulls' })
		.check({ force: true });
	await expect(item).toContainText('expected copies by plan end');
	await expect(item).toContainText('copies by the plan’s end');
	await expect(curves).toHaveCount(0);
	await expect(needed).toHaveCount(0);
	await expect(table4(page).getByRole('table').first().getByRole('columnheader')).toHaveText([
		'Milestone',
		'By plan end'
	]);
	await expect(row.getByRole('cell')).toHaveText([byEnd]);
	await expect(milestones.first().getByRole('cell')).toHaveText(byEnd);
});

test('the 4★ tab marks its results as updating from the edit on, and copies only fresh ones', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Xiangling');
	await copiesTab(page).click();
	const copy = table4(page).getByRole('button', { name: 'Copy as text' });
	await expect(copy).toBeEnabled();
	await expect(table4(page)).not.toHaveAttribute('aria-busy', 'true');

	// Hold the edit in its debounce: the previous counts are on screen, but no newer plan has come
	// back yet to say the 4★ results are pending (Codex review).
	await showInputs(page, 'Starting state');
	await page.clock.install();
	await page.getByRole('spinbutton', { name: 'Pity' }).first().fill('40');
	await expect(table4(page)).toHaveAttribute('aria-busy', 'true');
	await expect(table4(page).getByText('Updating…')).toBeVisible();
	await expect(copy).toBeDisabled();
	await page.clock.runFor(1000);
	await expect(copy).toBeEnabled();
	await expect(table4(page).getByText('Updating…')).toHaveCount(0);

	// A type change keeps the item's id: until its own counts come, it is counting, not uncountable.
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.clock.runFor(1000);
	await expect(copy).toBeEnabled();
	await fourStars(page)
		.getByRole('group', { name: 'Type of Xiangling' })
		.getByText('Weapon')
		.click();
	await expect(page.getByText('nothing to chart')).toHaveCount(0);
	await expect(copy).toBeDisabled();
	await page.clock.runFor(1000);
	await expect(copiesOf(page, 'Xiangling').locator('[data-milestone]')).toHaveCount(5);
	await expect(copy).toBeEnabled();
});

test('a 4★ given a role again counts its copies rather than ruling them out', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Xiangling');
	const role = (name: string) =>
		page.getByRole('group', { name: '1. Character 1 · Character Event' }).getByText(name);
	await role('None').click();
	await copiesTab(page).click();
	const item = copiesOf(page, 'Xiangling');
	await expect(item).toContainText('The plan’s pulls can’t give a copy.');

	// Featured again, held in the debounce: the empty milestones on screen are the old input's
	// (Codex review). After the plan, until the counts, it is the same (results.test.ts).
	await page.clock.install();
	await role('Featured').click();
	await expect(item).toContainText('Counting copies…');
	await expect(item).not.toContainText('can’t give');
	await page.clock.runFor(1000);
	await expect(item.locator('[data-milestone]')).toHaveCount(7);
	await expect(item).not.toContainText('Counting copies…');
});

test('a 4★ weapon counts past R5, to as many copies as asked', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: '+ 4★' }).click();
	const field = fourStars(page).getByRole('spinbutton', { name: 'Count up to this many copies' });
	// A character stops at C6, so it has no such field.
	await expect(field).toHaveCount(0);
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Lance');
	await fourStars(page).getByRole('group', { name: 'Type of Lance' }).getByText('Weapon').click();
	await expect(field).toHaveValue('5');
	await copiesTab(page).click();
	const item = copiesOf(page, 'Lance');
	const names = item.locator('[data-milestone]').getByRole('rowheader');
	const upTo5 = ['Lance ×1', 'Lance ×2', 'Lance ×3', 'Lance ×4', 'Lance ×5'];
	await expect(names).toHaveText(upTo5);

	await field.fill('15');
	await expect(names).toHaveText([...upTo5, 'Lance ×10', 'Lance ×15']);
	// The 4★ counts' own time, apart from the plan's.
	await expect(
		page.getByText(/^Computed in \d+ ms, 4★ copies in [\d.]+ m?s · model/)
	).toBeVisible();
	await expect(item.getByText('Updating…')).toHaveCount(0);
	await expect(curves4(page).locator('svg path')).toHaveCount(7);
	await expect(table4(page).getByRole('row', { name: /^Lance ×15/ })).toBeVisible();
	const bar = item.getByRole('figure', { name: /^Where Lance ends up/ });
	await expect(bar.getByRole('listitem')).toHaveCount(8);
	await expect(bar).toContainText('Lance ×5–9');
	await expect(bar).toContainText('Lance ×10–14');
	await expect(bar).toContainText('Lance ×15+');

	// Any count, not only whole R5s; it survives a reload.
	await field.fill('11');
	await expect(names).toHaveText([...upTo5, 'Lance ×10', 'Lance ×11']);
	await page.reload();
	await expect(field).toHaveValue('11');

	await field.fill('60');
	await expect(
		fourStars(page).getByText('Enter 5–50 copies. Counts of 1–5 always show.')
	).toBeVisible();
	await expect(field).toHaveAttribute('aria-invalid', 'true');
	await field.fill('5');
	await copiesTab(page).click();
	await expect(names).toHaveText(upTo5);
});
