// 4★ targets (phase 13, PLAN.md §1.9, §4.2, §4.3 item 7): wanting a 4★ on a wish card, beside its 5★ or
// alone, on every wish; where the results show it; and what it changes elsewhere.
import { expect, test, type Page } from '@playwright/test';
import { showInputs } from './inputTabs';

const results = (page: Page) => page.getByRole('region', { name: /^At / });
const table = (page: Page) => page.getByRole('region', { name: 'All milestones' });
const fourStars = (page: Page) => page.getByRole('region', { name: 'Also count a 4★' });
const card = (page: Page, n: number) => page.locator('[data-objective]').nth(n - 1);
const target = (page: Page, name: string) =>
	page.getByRole('group', { name: `4★ target: ${name}`, exact: true });
const outcomes = (page: Page) =>
	page.getByRole('figure', { name: 'Furthest milestone reached' }).getByRole('listitem');
const only = (page: Page, n = 1) => card(page, n).getByRole('switch', { name: /^Only the 4★/ });
const starglitter = (page: Page) =>
	page.getByRole('switch', { name: 'Count Starglitter from these pulls' });

async function open(page: Page, plan?: object) {
	const hash = plan && '#p=' + Buffer.from(JSON.stringify(plan)).toString('base64url');
	await page.goto('/' + (hash ?? ''));
	await expect(results(page).or(page.getByRole('alert')).first()).toBeVisible();
}
/** The latest results, all of them: nothing dimmed or on its way. */
const settled = (page: Page) => expect(page.locator('[aria-busy="true"]')).toHaveCount(0);

/** Wants a new featured 4★ on card `n`, up to `level`. */
async function want(page: Page, n: number, name: string, level: string) {
	await card(page, n)
		.getByRole('button', { name: /^\+ (Also want a|Another) featured 4★$/ })
		.click();
	// The new 4★'s name has the focus.
	await page.keyboard.type(name);
	await target(page, name).getByRole('combobox', { name: 'Target' }).selectOption(level);
}
/** Cells of a milestone's row: at the budget, possible from, median, mean, 90% by, guaranteed from. */
const cells = (page: Page, milestone: string) =>
	table(page)
		.getByRole('row')
		.filter({ has: page.getByRole('rowheader', { name: milestone, exact: true }) })
		.getByRole('cell');

test('a card wants a featured 4★ beside its 5★', async ({ page }) => {
	await open(page);
	await card(page, 1).getByRole('textbox', { name: 'Character' }).fill('Furina');
	await want(page, 1, 'Xiangling', 'C1');
	await settled(page);

	await expect(results(page).locator('[data-milestone]').getByRole('rowheader')).toHaveText([
		'Furina C0',
		'Xiangling C0',
		'Xiangling C1',
		'Furina + Xiangling'
	]);
	await expect(outcomes(page)).toContainText([
		'Neither Furina C0 nor Xiangling C1',
		'Only Furina C0 finished',
		'Only Xiangling C1 finished',
		'Furina + Xiangling'
	]);
	// Its 5★ keeps its guarantee; nothing guarantees the 4★, so neither the card.
	await expect(cells(page, 'Furina C0').last()).toHaveText('180');
	for (const m of ['Xiangling C0', 'Xiangling C1', 'Furina + Xiangling'])
		await expect(cells(page, m).last()).toHaveText('Never');
	await expect(card(page, 1).getByRole('list', { name: 'Milestones' })).toHaveText(
		/C0\s*Xiangling C0\s*Xiangling C1\s*Both/
	);

	// The 4★ is tracked below, featured there for its target; renaming it renames it everywhere.
	const tracked = fourStars(page);
	await expect(tracked).toContainText('Pulling for C1 on card 1.');
	await expect(tracked).toContainText('Featured, as its target is on this card');
	await tracked.getByRole('textbox', { name: '4★ character' }).fill('Bennett');
	await expect(cells(page, 'Furina + Bennett')).not.toHaveCount(0);
	await expect(target(page, 'Bennett')).toBeVisible();

	// Without the target the 4★ stays, still featured, and the card is its 5★ again.
	await page.getByRole('button', { name: 'Remove 4★ target Bennett' }).click();
	await expect(
		card(page, 1).getByRole('button', { name: '+ Also want a featured 4★' })
	).toBeFocused();
	await expect(results(page).locator('[data-milestone]')).toHaveCount(1);
	await expect(tracked.getByRole('radio', { name: 'Featured' })).toBeChecked();
});

test('a card can want only its 4★, and wants its 5★ again without one', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ Weapon' }).click();
	await page.getByRole('button', { name: 'Remove Character 1' }).click();
	const weapon = card(page, 1).getByRole('textbox', { name: 'Weapon', exact: true });
	await weapon.fill('Splendor');
	await expect(only(page)).toHaveCount(0);
	await want(page, 1, 'Dragon’s Bane', 'R5');
	await only(page).check({ force: true });

	await expect(weapon).toHaveCount(0);
	await expect(card(page, 1).getByRole('group', { name: 'Fate Points' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Remove Dragon’s Bane' }).first()).toBeVisible();
	await settled(page);
	await expect(results(page).locator('[data-milestone]')).toHaveCount(5);
	// research/fourstar_target.mjs: a featured weapon's R5 at 211.3 pulls on average from 4★ pity 0.
	await showInputs(page, 'Starting state');
	await page.getByRole('switch', { name: 'Enter my 4★ pity' }).check({ force: true });
	await expect(cells(page, 'Dragon’s Bane R5').nth(3)).toHaveText('211.3');
	await expect(cells(page, 'Dragon’s Bane R5').nth(2)).toHaveText('199');
	await expect(cells(page, 'Dragon’s Bane R5').nth(4)).toHaveText('328');

	// Another type is another item: the target goes, and the card's 5★ is back as it was.
	await showInputs(page, 'Objectives');
	await fourStars(page)
		.getByRole('group', { name: 'Type of Dragon’s Bane' })
		.getByText('Character')
		.click();
	await expect(weapon).toHaveValue('Splendor');
	await expect(only(page)).toHaveCount(0);
	await expect(results(page).locator('[data-milestone]')).toHaveCount(1);
	await expect(results(page).locator('[data-milestone]')).toContainText('Splendor R1');
});

test('a target on a phase’s earlier card can move to its last one, which takes fewer pulls', async ({
	page
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ Character' }).click();
	await want(page, 1, 'Xiangling', 'C6');
	const hint = card(page, 1).getByRole('button', { name: 'Move it to card 2' });
	await expect(hint).toHaveCount(0);
	// On different phases the wishes differ: only the target's features the 4★.
	await page.getByRole('button', { name: 'Same phase: Character 1 and Character 2' }).click();
	await expect(hint).toBeVisible();
	await settled(page);
	const mean = async (m: string) => Number(await cells(page, m).nth(3).innerText());
	const before = await mean('Character 2 C0');
	await hint.click();
	await expect(target(page, 'Xiangling').getByRole('textbox')).toBeFocused();
	await expect(card(page, 2).locator('[data-goal]')).toHaveCount(1);
	await expect(page.getByRole('button', { name: /^Move it to card/ })).toHaveCount(0);
	await expect(cells(page, 'Character 2 + Xiangling')).not.toHaveCount(0);
	await settled(page);
	// PLAN.md §1.9: about 300 pulls on average against 258.
	expect(before - (await mean('Character 2 + Xiangling'))).toBeGreaterThan(35);

	// A card that wants only the 4★ goes with it.
	await page.getByRole('button', { name: 'Move Character 2 up' }).click();
	// The switch slides with its card.
	await page.waitForFunction(() => document.getAnimations().length === 0);
	await only(page).check({ force: true });
	await card(page, 1).getByRole('button', { name: 'Move it to card 2' }).click();
	await expect(page.locator('[data-objective]')).toHaveCount(1);
	await expect(target(page, 'Xiangling').getByRole('textbox')).toBeFocused();
});

test('targets and Starglitter mode keep each other out', async ({ page }) => {
	await open(page);
	await want(page, 1, 'Xiangling', 'C0');
	await showInputs(page, 'Budget');
	await expect(starglitter(page)).toBeDisabled();
	await expect(page.getByText('Not with a 4★ target, which card 1 has.')).toBeVisible();
	// The phone bar's switch too.
	await page.setViewportSize({ width: 390, height: 844 });
	const bar = page.getByRole('region', { name: 'Quick budget' });
	await expect(bar.getByRole('switch', { name: 'Starglitter' })).toBeDisabled();
	await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
	await page.setViewportSize({ width: 1280, height: 720 });
	await showInputs(page, 'Objectives');
	await page.getByRole('button', { name: 'Remove 4★ target Xiangling' }).click();
	await showInputs(page, 'Budget');
	await starglitter(page).check({ force: true });
	await showInputs(page, 'Objectives');
	const add = card(page, 1).getByRole('button', { name: '+ Also want a featured 4★' });
	await expect(add).toBeDisabled();
	await expect(card(page, 1)).toContainText('Not with “Count Starglitter from these pulls” on');

	// A plan from elsewhere with both says so on the card, and turning the mode off settles it.
	await open(page, {
		v: 1,
		objectives: [{ kind: 'character', id: 'a', name: 'Furina', current: -1, target: 0 }],
		fourStars: [
			{ id: 'x', name: 'Xiangling', type: 'character', goal: { on: 'a', current: -1, target: 0 } }
		],
		budget: { parts: [{ mode: 'pulls', pulls: 90 }], starglitter: { on: true, maxedShare: 0.5 } }
	});
	await page.reload();
	await expect(target(page, 'Xiangling')).toContainText('4★ targets don’t work with');
	await showInputs(page, 'Budget');
	await starglitter(page).uncheck({ force: true });
	await expect(results(page).locator('[data-milestone]')).toHaveCount(3);
});

test('a Chronicled card wants 4★s of either type from its list', async ({ page }) => {
	await open(page);
	await page.getByRole('button', { name: '+ Chronicled' }).click();
	await page.getByRole('button', { name: 'Remove Character 1' }).click();
	const add = card(page, 1).getByRole('button', {
		name: /^\+ (Also want a|Another) 4★ from its list$/
	});
	const pick = card(page, 1).getByRole('group', { name: 'Which 4★?' });
	await add.click();
	await expect(pick.getByRole('button', { name: 'New 4★ character' })).toBeFocused();
	await pick.getByRole('button', { name: 'Cancel' }).click();
	await expect(add).toBeFocused();
	await add.click();
	await pick.getByRole('button', { name: 'New 4★ character' }).click();
	await page.keyboard.type('Gaming');
	await add.click();
	await pick.getByRole('button', { name: 'New 4★ weapon' }).click();
	await page.keyboard.type('Rust');
	// The wish's own 4★ counts decide the odds.
	await expect(card(page, 1).getByRole('spinbutton', { name: '4★ weapons' })).toBeVisible();
	await expect(fourStars(page)).toContainText('In this wish, as its target is on this card');
	await only(page).check({ force: true });
	await expect(card(page, 1).getByRole('group', { name: 'Designated Items' })).toHaveCount(0);
	await settled(page);
	await expect(outcomes(page)).toContainText([
		'No milestone yet',
		'Only Gaming C0',
		'Only Rust R1',
		'Gaming + Rust'
	]);
	const some = await cells(page, 'Gaming C0').nth(3).innerText();
	await card(page, 1).getByRole('spinbutton', { name: '4★ characters' }).fill('13');
	await expect(cells(page, 'Gaming C0').nth(3)).not.toHaveText(some);
	expect(Number(await cells(page, 'Gaming C0').nth(3).innerText())).toBeGreaterThan(Number(some));
});

test('a card takes several targets, up to what its wish features', async ({ page }) => {
	await open(page);
	// One tracked already can be picked, and one off-banner elsewhere keeps its roles.
	await page.getByRole('button', { name: '+ 4★' }).click();
	await fourStars(page).getByRole('textbox', { name: '4★ character' }).fill('Bennett');
	const add = card(page, 1).getByRole('button', { name: /featured 4★$/ });
	await add.click();
	const pick = card(page, 1).getByRole('group', { name: 'Which 4★?' });
	await pick.getByRole('button', { name: 'Bennett' }).click();
	await expect(target(page, 'Bennett').getByRole('combobox', { name: 'Target' })).toBeFocused();
	await want(page, 1, 'Xiangling', 'C0');
	await want(page, 1, 'Sucrose', 'C0');
	await expect(add).toBeDisabled();
	await expect(card(page, 1)).toContainText('The wish features three 4★s, all taken.');
	await only(page).check({ force: true });
	await settled(page);
	await expect(outcomes(page)).toContainText([
		'No milestone yet',
		'1 of 3 4★s finished',
		'2 of 3 4★s finished',
		'Bennett + Xiangling + Sucrose'
	]);
	const shares = (await outcomes(page).allInnerTexts()).map((t) =>
		Number(t.match(/([\d.]+)%/)![1])
	);
	expect(Math.abs(shares.reduce((a, x) => a + x, 0) - 100)).toBeLessThan(0.05);
});

test('the 4★ tab counts from the target’s level, to certain by the plan’s end', async ({
	page
}) => {
	await open(page);
	await want(page, 1, 'Xiangling', 'C4');
	await target(page, 'Xiangling').getByRole('combobox', { name: 'Current' }).selectOption('C2');
	await settled(page);
	const chance = await cells(page, 'Xiangling C4').first().innerText();
	const tabs = page.getByRole('tablist', { name: 'Results' });
	await expect(tabs.getByRole('tab')).toHaveText(['Objectives', '4★ copies']);
	await tabs.getByRole('tab', { name: '4★ copies' }).click();
	const rows = page.getByRole('region', { name: 'All 4★ milestones' });
	const row = (level: string) =>
		rows
			.getByRole('row')
			.filter({ has: page.getByRole('rowheader', { name: `Xiangling ${level}`, exact: true }) })
			.getByRole('cell');
	await expect(row('C2')).toHaveCount(0);
	await expect(row('C4').first()).toHaveText(chance);
	await expect(row('C4').nth(1)).toHaveText('100%');
	await expect(row('C5').nth(1)).not.toHaveText('100%');
	await expect(rows.getByRole('rowheader', { name: 'Xiangling C6' })).toBeVisible();
});

test('a 4★’s copy can be assumed reached, in pulls after it', async ({ page }) => {
	await open(page);
	await want(page, 1, 'Xiangling', 'C1');
	await only(page).check({ force: true });
	await settled(page);
	await results(page).getByRole('button', { name: 'Assume Xiangling C0 reached' }).click();
	await expect(results(page).getByRole('group', { name: 'Assumption' })).toContainText(
		'Assuming Xiangling C0 reached'
	);
	const later = page.getByRole('region', { name: /^Milestones (given|after) Xiangling C0$/ });
	await expect(later.getByRole('rowheader')).toHaveText(['Xiangling C1']);
	await results(page).getByText('Pulls after it', { exact: true }).click();
	await expect(
		page.getByRole('region', { name: 'Milestones after Xiangling C0' }).getByRole('cell').last()
	).toHaveText('Never');
	await expect(
		page.getByRole('figure', { name: /^Pulls needed after Xiangling C0/ })
	).toBeVisible();
});

test('a card’s 5★ and 4★ together can be assumed reached, both ways', async ({ page }) => {
	await open(page);
	await card(page, 1).getByRole('textbox', { name: 'Character' }).fill('Furina');
	await want(page, 1, 'Xiangling', 'C6');
	await page.getByRole('button', { name: '+ Character' }).click();
	await showInputs(page, 'Starting state');
	await page
		.getByRole('group', { name: 'Capturing Radiance counter' })
		.getByText('1', { exact: true })
		.click();
	await page.getByRole('switch', { name: 'Enter my 4★ pity' }).check({ force: true });
	await settled(page);
	await results(page).getByRole('button', { name: 'Assume Furina + Xiangling reached' }).click();
	// One of its copies or its 5★ alone implies nothing about the other, so neither can be.
	await expect(
		results(page).getByRole('button', { name: 'Assume Xiangling C6 reached' })
	).toHaveCount(0);
	const given = page.getByRole('region', { name: 'Milestones given Furina + Xiangling' });
	await expect(given.getByRole('rowheader')).toHaveText(['Character 2 C0']);
	await results(page).getByText('Pulls after it', { exact: true }).click();
	// PLAN.md §2.13: 57.66 pulls on average (simulated: 57.61 ± 0.07).
	const after = page.getByRole('region', { name: 'Milestones after Furina + Xiangling' });
	await expect(after.getByRole('row', { name: /^Character 2 C0/ })).toContainText('57.7');
});

test('targets survive a reload and a share link, and older plans load without', async ({
	page,
	browser
}) => {
	await open(page);
	await page.getByRole('button', { name: '+ Character' }).click();
	await want(page, 2, 'Xiangling', 'C3');
	await only(page, 2).check({ force: true });
	await settled(page);
	const text = await results(page).locator('[data-milestone]').allInnerTexts();
	expect(text).toHaveLength(5);
	await expect
		.poll(() => page.evaluate(() => localStorage.getItem('genshin-gacha-calc:plan')))
		.toMatch(/"fiveStar":false/);
	const same = async (p: Page) => {
		await expect(target(p, 'Xiangling').getByRole('combobox', { name: 'Target' })).toHaveValue('3');
		await expect(only(p, 2)).toBeChecked();
		await settled(p);
		await expect(results(p).locator('[data-milestone]')).toHaveCount(5);
		expect(await results(p).locator('[data-milestone]').allInnerTexts()).toEqual(text);
	};
	await page.reload();
	await same(page);

	await page.evaluate(() => {
		navigator.clipboard.writeText = async (t: string) => {
			(window as unknown as { copied: string }).copied = t;
		};
	});
	await page.getByRole('button', { name: 'Copy share link' }).click();
	const link = await page.waitForFunction(() => (window as unknown as { copied?: string }).copied);
	const other = await (await browser.newContext()).newPage();
	await other.goto((await link.jsonValue())!);
	await same(other);

	// A plan from before targets.
	await open(other, {
		v: 1,
		objectives: [{ kind: 'character', id: 'a', name: 'Furina', current: -1, target: 0 }],
		fourStars: [{ id: 'x', name: 'Bennett', type: 'character', roles: { a: 'featured' } }]
	});
	await other.reload();
	await expect(other.locator('[data-goal]')).toHaveCount(0);
	await expect(results(other).locator('[data-milestone]')).toHaveCount(1);
});
