import { expect, test } from '@playwright/test';

test('the methodology page renders the model and is linked from the planner', async ({ page }) => {
	await page.goto('/');
	await page.getByRole('link', { name: 'How the odds are computed' }).click();
	await expect(page).toHaveURL(/\/methodology$/);
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('How the odds are computed');

	const pity = page.getByRole('region', { name: '5★ rates and pity', exact: true });
	await expect(pity.getByRole('row', { name: /^Character Event/ })).toContainText('62.30');
	await expect(pity.getByRole('row', { name: /^Weapon Event/ })).toContainText('1.878%');
	await expect(pity.getByRole('row', { name: /^Chronicled Wish/ })).toContainText('62.30');
	const chronicled = page.getByRole('region', { name: 'Chronicled Wish', exact: true });
	await expect(chronicled.getByRole('row', { name: /^0 Fate Points/ })).toContainText('50%');
	await expect(chronicled).toContainText(
		'at most 180 pulls from pity 0, or 90 with the Fate Point'
	);

	const radiance = page.getByRole('region', { name: 'Capturing Radiance', exact: true });
	await expect(radiance.getByRole('row', { name: /^2\b/ })).toContainText('54.49%');
	await expect(radiance).toContainText('gives exactly the official 55%');

	// Near-certain chances don't round to 100%.
	const copies = page.getByRole('region', { name: 'Typical featured 4★ copies during a 5★ goal' });
	await expect(copies.getByRole('row', { name: /^C6 character/ })).toContainText('> 99.9%');
	await expect(copies.getByRole('row', { name: /^R5 weapon/ })).toContainText('> 99.9%');

	const targets = page.getByRole('region', { name: 'Pulls to finish a 4★ target' });
	await expect(
		targets.getByRole('row', { name: /^Featured 4★ character, C6/ }).getByRole('cell')
	).toHaveText(['237.3', '228', '342', '461']);

	// The chart reads out by keyboard.
	const plot = page.getByRole('slider', { name: /Read the curves at a pull/ });
	await plot.focus();
	await page.keyboard.press('Home');
	await expect(plot).toHaveAttribute(
		'aria-valuetext',
		/Pull 1 since the last 5★: Character Event 0\.6%, Weapon Event 0\.7%/
	);
	await page.keyboard.press('End');
	await expect(plot).toHaveAttribute(
		'aria-valuetext',
		/Pull 90 .*Character Event 100\.0%, Weapon Event not reachable/
	);
});
