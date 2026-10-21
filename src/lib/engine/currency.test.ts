import { describe, expect, it } from 'vitest';
import { currencyToPulls, type CurrencyInput } from './currency';

const all = { fates: true, primogems: true, crystals: true, starglitter: true };

describe('currency → pulls (PLAN.md §1.6)', () => {
	it('adds fates, whole pulls of Primogems + Genesis Crystals, and Starglitter / 5', () => {
		const c: CurrencyInput = {
			amounts: { fates: 12, primogems: 3000, crystals: 295, starglitter: 23 },
			include: all
		};
		// (3000 + 295) / 160 = 20 r 95; 23 / 5 = 4 r 3.
		expect(currencyToPulls(c)).toEqual({
			pulls: 36,
			fromFates: 12,
			fromGems: 20,
			fromStarglitter: 4,
			gemsLeft: 95,
			gemsShort: 65,
			starglitterLeft: 3,
			starglitterShort: 2
		});
	});

	it('Genesis Crystals combine with Primogems before dividing', () => {
		const c: CurrencyInput = {
			amounts: { fates: 0, primogems: 100, crystals: 60, starglitter: 0 },
			include: all
		};
		expect(currencyToPulls(c).fromGems).toBe(1);
		expect(currencyToPulls({ ...c, include: { ...all, crystals: false } }).fromGems).toBe(0);
	});

	it('excluded sources count as zero', () => {
		const amounts = { fates: 5, primogems: 1600, crystals: 0, starglitter: 10 };
		const none = { fates: false, primogems: false, crystals: false, starglitter: false };
		expect(currencyToPulls({ amounts, include: none }).pulls).toBe(0);
		expect(currencyToPulls({ amounts, include: { ...none, starglitter: true } }).pulls).toBe(2);
	});
});
