// 5★ pity: per-pull rates and the interval distributions between 5★s (PLAN.md §1.1).
import type { Dist } from '../dist/pmf';
import { PITY, type PityBanner } from './params';

/** 5★ rate on the k-th pull since the last 5★ (k ≥ 1). */
export function rate(banner: PityBanner, k: number): number {
	const c = PITY[banner];
	if (k >= c.hard) return 1;
	return Math.min(1, c.base + c.step * Math.max(0, k - c.softStart + 1));
}

const firstCache = new Map<string, Dist>();

/**
 * Pulls until the next 5★ when `pity` pulls have been made since the last one: f(pity + x) / S(pity).
 * Computed as a running product of conditional survivals, so it needs no division and keeps full
 * relative precision. The support is 1 … (last pull with rate < 1) − pity, and exactly 1 once the
 * next pull is certain (weapon pity ≥ 76).
 */
export function firstIntervalPmf(banner: PityBanner, pity: number): Dist {
	const key = `${banner}:${pity}`;
	let d = firstCache.get(key);
	if (!d) {
		const values: number[] = [];
		let surv = 1;
		for (let x = 1; ; x++) {
			const r = rate(banner, pity + x);
			values.push(surv * r);
			if (r >= 1) break;
			surv *= 1 - r;
		}
		d = { start: 1, p: Float64Array.from(values) };
		firstCache.set(key, d);
	}
	return d;
}

/** Pulls between consecutive 5★s, f_b(x). */
export function intervalPmf(banner: PityBanner): Dist {
	return firstIntervalPmf(banner, 0);
}

/** Longest possible first interval from `pity`: the largest x with f^(pity)(x) > 0. */
export function firstIntervalMax(banner: PityBanner, pity: number): number {
	return firstIntervalPmf(banner, pity).p.length;
}

/** Longest possible interval between 5★s: 90 (character, Chronicled), 77 (weapon). */
export function intervalMax(banner: PityBanner): number {
	return firstIntervalMax(banner, 0);
}

/** Mean pulls per 5★; its reciprocal is the consolidated rate. */
export function meanInterval(banner: PityBanner): number {
	const f = intervalPmf(banner);
	let m = 0;
	for (let i = 0; i < f.p.length; i++) m += (f.start + i) * f.p[i];
	return m;
}
