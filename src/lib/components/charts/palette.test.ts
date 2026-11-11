import { describe, expect, it } from 'vitest';
import {
	fourStarColor,
	hexToOklch,
	milestoneColors,
	objectiveColor,
	oklchHex,
	SLOTS
} from './palette';

const SURFACE = { light: '#ffffff', dark: '#1a1815' } as const;
const MODES = ['light', 'dark'] as const;

/** WCAG relative luminance and contrast ratio. */
function luminance(hex: string): number {
	const [r, g, b] = [1, 3, 5].map((i) => {
		const c = parseInt(hex.slice(i, i + 2), 16) / 255;
		return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
	});
	return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a: string, b: string): number {
	const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
	return (x + 0.05) / (y + 0.05);
}

describe('palette', () => {
	it('assigns slots in their fixed order', () => {
		expect(SLOTS).toHaveLength(8);
		SLOTS.forEach((s, i) => expect(objectiveColor(i)).toBe(s));
	});

	it('gives 4★ lines the slots in reverse order, apart from the first four objectives', () => {
		SLOTS.forEach((s, i) => expect(fourStarColor(SLOTS.length - 1 - i)).toBe(s));
		const objectives = new Set([0, 1, 2, 3].map(objectiveColor));
		for (let i = 0; i < 4; i++) expect(objectives.has(fourStarColor(i))).toBe(false);
	});

	it('OKLCH round-trips in-gamut colors', () => {
		for (const s of SLOTS)
			for (const mode of MODES) expect(oklchHex(...hexToOklch(s[mode]))).toBe(s[mode]);
	});

	it('pulls out-of-gamut chroma in, holding lightness', () => {
		const hex = oklchHex(0.9, 0.4, 0.5);
		expect(hex).toMatch(/^#[0-9a-f]{6}$/);
		expect(hexToOklch(hex)[0]).toBeCloseTo(0.9, 2);
	});

	it('a single milestone uses the slot color', () => {
		SLOTS.forEach((s, i) => expect(milestoneColors(i, 1)).toEqual([s]));
	});

	it('ramps are monotone in lightness, hold the hue and clear 2:1 on the surface', () => {
		for (let n = 2; n <= 11; n++) {
			for (let i = 0; i < SLOTS.length; i++) {
				const ramp = milestoneColors(i, n);
				expect(ramp).toHaveLength(n);
				for (const mode of MODES) {
					const lch = ramp.map((c) => hexToOklch(c[mode]));
					const hue = hexToOklch(SLOTS[i][mode])[2];
					const sign = mode === 'light' ? -1 : 1;
					for (let k = 1; k < n; k++) {
						const step = sign * (lch[k][0] - lch[k - 1][0]);
						expect(step, `slot ${i} n=${n} ${mode}`).toBeGreaterThan(0.03);
						// 0.12 per step, give or take 8-bit rounding.
						expect(step).toBeLessThanOrEqual(0.125);
					}
					for (const [, C, h] of lch) {
						if (C < 0.03) continue;
						const dh = Math.abs(Math.atan2(Math.sin(h - hue), Math.cos(h - hue)));
						expect(dh, `slot ${i} n=${n} ${mode} hue`).toBeLessThan(0.05);
					}
					for (const c of ramp)
						expect(contrast(c[mode], SURFACE[mode]), `${c[mode]} ${mode}`).toBeGreaterThanOrEqual(
							2
						);
				}
			}
		}
	});
});
