// Shared timing of 4★ drops for tracked copies and Starglitter.
import type { Dist } from '../dist/pmf';
import { FOUR_STAR, PITY, type PityBanner } from '../model/params';
import { intervalPmf } from '../model/pity';
import { rate4 } from '../model/starglitter';
import type { FourStarStart } from './types';

// -- The 4★ state: index p₄·G + g, p₄ = 0 … hard (a 5★ can push it to hard), g the guarantee --------

/** 2 on banners with a 4★ guarantee, 1 on the Chronicled Wish. */
export const guarantees = (b: PityBanner) => (FOUR_STAR[b].featured > 0 ? 2 : 1);
const width4 = (b: PityBanner) => (FOUR_STAR[b].hard + 1) * guarantees(b);

/** One pull that isn't a 5★, on a distribution over the 4★ state. */
function no5Step(b: PityBanner, s: Float64Array): Float64Array {
	const { hard, featured } = FOUR_STAR[b];
	const G = guarantees(b);
	const out = new Float64Array(s.length);
	for (let p4 = 0; p4 <= hard; p4++) {
		const r = rate4(b, p4 + 1);
		for (let g = 0; g < G; g++) {
			const w = s[p4 * G + g];
			if (w === 0) continue;
			const pf = g ? 1 : featured;
			out[0] += w * r * pf;
			out[G - 1] += w * r * (1 - pf);
			if (r < 1) out[Math.min(p4 + 1, hard) * G + g] += w * (1 - r);
		}
	}
	return out;
}

/** A 5★ pull: no 4★, but 4★ pity still advances. */
export function fiveStep(b: PityBanner, s: Float64Array): Float64Array {
	const { hard } = FOUR_STAR[b];
	const G = guarantees(b);
	const out = new Float64Array(s.length);
	for (let p4 = 0; p4 <= hard; p4++)
		for (let g = 0; g < G; g++) out[Math.min(p4 + 1, hard) * G + g] += s[p4 * G + g];
	return out;
}

/** The 4★ state immediately before the next 5★. The interval starts at one pull. */
export function beforeFiveStar(b: PityBanner, start: Float64Array, f: Dist): Float64Array {
	const next = new Float64Array(start.length);
	let s = start;
	for (let i = 0; i < f.p.length; i++) {
		for (let x = 0; x < next.length; x++) next[x] += f.p[i] * s[x];
		s = no5Step(b, s);
	}
	return next;
}

const priorCache = new Map<PityBanner, Float64Array[]>();

/**
 * The Unknown 4★ state: the joint chain's long run given the banner's 5★ pity p (PLAN.md §1.8).
 * The 5★ timing never depends on the 4★ state, so given p it is ν, the long-run state right after a
 * 5★, followed by p pulls without one. ν is the fixed point of a whole 5★ interval, which a 4★
 * state forgets almost entirely, so each iteration cuts the change about a hundredfold.
 */
export function fourStarPrior(b: PityBanner, p: number): Float64Array {
	let byPity = priorCache.get(b);
	if (!byPity) {
		const f = intervalPmf(b);
		let nu: Float64Array = new Float64Array(width4(b));
		nu[0] = 1;
		for (let it = 0; it < 200; it++) {
			const next = fiveStep(b, beforeFiveStar(b, nu, f));
			const moved = next.reduce((d, x, i) => Math.max(d, Math.abs(x - nu[i])), 0);
			nu = next;
			// About ten iterations reach rounding (2–3·10⁻¹⁶ on entries up to 1).
			if (moved <= 4 * Number.EPSILON) break;
		}
		byPity = [nu];
		for (let q = 1; q < PITY[b].hard; q++) byPity.push(no5Step(b, byPity[q - 1]));
		priorCache.set(b, byPity);
	}
	return byPity[p];
}

/** A banner's 4★ state at the plan's start: as entered, or the Unknown prior. */
export function fourStarStartState(
	b: PityBanner,
	pity5: number,
	known: FourStarStart | null
): Float64Array {
	if (!known) return fourStarPrior(b, pity5);
	const s = new Float64Array(width4(b));
	s[known.pity * guarantees(b) + (known.guaranteed && guarantees(b) === 2 ? 1 : 0)] = 1;
	return s;
}
