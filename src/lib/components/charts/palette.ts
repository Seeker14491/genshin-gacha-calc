// Chart colors (PLAN.md §4.3): one categorical hue per objective, in a fixed order and never cycled
// (so at most 8 objectives), and an ordinal lightness ramp of that hue across the objective's
// milestones, darker for later ones in light mode and lighter in dark mode.
//
// The eight slots are the validated default categorical palette (dataviz skill, palette.md), in its
// order. Ramps are computed in OKLCH at the slot's hue, with chroma reduced only as far as the sRGB
// gamut requires. Tracked 4★s take the slots from the other end, ramped across their copies.

export interface ModeColor {
	light: string;
	dark: string;
}

/** Categorical slots in their fixed order (blue, orange, aqua, yellow, magenta, green, violet, red). */
export const SLOTS: readonly ModeColor[] = [
	{ light: '#2a78d6', dark: '#3987e5' },
	{ light: '#eb6834', dark: '#d95926' },
	{ light: '#1baf7a', dark: '#199e70' },
	{ light: '#eda100', dark: '#c98500' },
	{ light: '#e87ba4', dark: '#d55181' },
	{ light: '#008300', dark: '#008300' },
	{ light: '#6250d6', dark: '#9085e9' },
	{ light: '#e34948', dark: '#e66767' }
];

export const MAX_SERIES_HUES = SLOTS.length;

/** "No milestone yet" in an outcome bar. */
export const NONE_COLOR: ModeColor = { light: '#c3c2b7', dark: '#4a4945' };

// -- OKLab ⇄ sRGB ---------------------------------------------------------------------------------

const s2lin = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const lin2s = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

/** OKLCH of a hex color: [L, C, hue in radians]. */
export function hexToOklch(hex: string): [number, number, number] {
	const [r, g, b] = [1, 3, 5].map((i) => s2lin(parseInt(hex.slice(i, i + 2), 16) / 255));
	const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
	const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
	const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
	const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
	const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
	const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
	return [L, Math.hypot(A, B), Math.atan2(B, A)];
}

/** Linear sRGB of an OKLCH color (hue in radians); may fall outside [0, 1]. */
function oklchToLinear(L: number, C: number, h: number): [number, number, number] {
	const a = C * Math.cos(h);
	const b = C * Math.sin(h);
	const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
		-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
		-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s
	];
}

const inGamut = (rgb: number[]) => rgb.every((c) => c >= -1e-6 && c <= 1 + 1e-6);

function toHex(rgb: number[]): string {
	return (
		'#' +
		rgb
			.map((c) =>
				Math.round(lin2s(Math.min(1, Math.max(0, c))) * 255)
					.toString(16)
					.padStart(2, '0')
			)
			.join('')
	);
}

/** OKLCH → hex, reducing chroma (hue and lightness held) until the color is in the sRGB gamut. */
export function oklchHex(L: number, C: number, h: number): string {
	if (inGamut(oklchToLinear(L, C, h))) return toHex(oklchToLinear(L, C, h));
	let lo = 0;
	let hi = C;
	for (let i = 0; i < 30; i++) {
		const mid = (lo + hi) / 2;
		if (inGamut(oklchToLinear(L, mid, h))) lo = mid;
		else hi = mid;
	}
	return toHex(oklchToLinear(L, lo, h));
}

// -- ramps ----------------------------------------------------------------------------------------

/** Lightness range per mode: light end first. Each end clears 2:1 against the page's surfaces. */
const RAMP = {
	light: { center: 0.57, from: 0.76, to: 0.38 },
	dark: { center: 0.69, from: 0.5, to: 0.88 }
};
/** Widest step for short ramps, so two milestones don't jump from pastel to near-black. */
const MAX_STEP = 0.12;

function rampLightness(mode: 'light' | 'dark', n: number): number[] {
	const r = RAMP[mode];
	const span = r.to - r.from;
	const step = Math.sign(span) * Math.min(MAX_STEP, Math.abs(span) / Math.max(1, n - 1));
	return Array.from({ length: n }, (_, i) => r.center + step * (i - (n - 1) / 2));
}

export const objectiveColor = (index: number): ModeColor => SLOTS[index % SLOTS.length];

/**
 * A tracked 4★'s hue: the slots in reverse order, so up to four objectives and four 4★s never share
 * one across the tabs. Reversing keeps the same adjacent pairs, the ones the validator checks for
 * lines.
 */
export const fourStarColor = (index: number): ModeColor =>
	SLOTS[SLOTS.length - 1 - (index % SLOTS.length)];

/** n colors in order: the slot color alone, or a lightness ramp of the slot's hue. */
export function rampColors(slot: ModeColor, n: number): ModeColor[] {
	if (n === 1) return [slot];
	const ramp = (mode: 'light' | 'dark') => {
		const [, C, h] = hexToOklch(slot[mode]);
		return rampLightness(mode, n).map((L) => oklchHex(L, Math.min(C, 0.16), h));
	};
	const light = ramp('light');
	const dark = ramp('dark');
	return light.map((l, i) => ({ light: l, dark: dark[i] }));
}

/** One color per milestone of an objective. */
export const milestoneColors = (index: number, n: number): ModeColor[] =>
	rampColors(objectiveColor(index), n);

/** One color per copy milestone of a tracked 4★. */
export const fourStarColors = (index: number, n: number): ModeColor[] =>
	rampColors(fourStarColor(index), n);
