// Test oracle for the 4★ refund stream (`FourStarRefunds`, PLAN.md §2.6): one pull-by-pull walk over
// 4★ pity, the 4★ guarantee, the copies pulled of every unmaxed featured character and the 4★s so
// far, with the refund as a distribution. Unlike the stream it doesn't split when 4★s drop from what
// drops, and it follows each trio member's copies directly. Off-banner 4★s pay by their expected
// ownership after the 4★s so far, as in the model; only the rates and refund values come from it. The
// Chronicled Wish's walk follows every list character's copies instead, since the model is exact there.
import {
	COPIES_TO_C6,
	eventPool4,
	eventPools,
	FEATURED_4,
	FOUR_STAR,
	STARGLITTER,
	type Banner,
	type PityBanner
} from '../model/params';
import { fourStarRates, maxedCount, rate4, stationary4 } from '../model/starglitter';

/** P(Poisson(λ) ≥ k). */
function poissonAtLeast(lambda: number, k: number): number {
	let term = Math.exp(-lambda);
	let below = 0;
	for (let i = 0; i < k; i++) {
		below += term;
		term *= lambda / (i + 1);
	}
	return Math.max(0, 1 - below);
}

/** A trio's start state: the copies already pulled of its unmaxed members, and its chance. */
export interface TrioStart {
	copies: number[];
	p: number;
}

/** The refund after L pulls, indexed by Starglitter, with `size` characters to a non-featured 4★. */
export function fourStarOracle(
	banner: Banner,
	t: number,
	L: number,
	size = eventPool4(eventPools(), banner),
	trioStart?: readonly TrioStart[]
): Float64Array {
	return fourStarWalk(banner, t, L, size, trioStart).refund;
}

/**
 * `fourStarOracle`'s walk, with the trio's state after the L pulls too: its unmaxed members' copies,
 * sorted and joined, to their chance. On the character banner the trio may start owned
 * (`trioStart`, the copies in any order); it starts fresh otherwise.
 */
export function fourStarWalk(
	banner: Banner,
	t: number,
	L: number,
	size = eventPool4(eventPools(), banner),
	trioStart: readonly TrioStart[] = []
): { refund: Float64Array; trio: Map<string, number> } {
	const { hard, featured, offCharacter } = FOUR_STAR[banner];
	const unmaxed = banner === 'character' ? FEATURED_4 - maxedCount(FEATURED_4, t) : 0;
	const rates = fourStarRates(banner);
	// The weapon banner's pool ends with the current trio, maxed as the character banner's; nothing
	// before owns it, so it pays like the rest.
	const trio = banner === 'weapon' ? FEATURED_4 : 0;
	const poolMaxed = (maxedCount(size - trio, t) + maxedCount(trio, t)) / size;
	const value = (copies: number) =>
		STARGLITTER.char4[copies === 0 ? 0 : copies < COPIES_TO_C6 ? 1 : 2];
	/** P(0), P(2), P(5) of an off-banner 4★ after n 4★s. */
	const offValues = (n: number) => {
		const lambda = ((rates.offCharacter / rates.all) * n) / size;
		const none = Math.exp(-lambda);
		const c6 = poissonAtLeast(lambda, COPIES_TO_C6);
		const u = 1 - poolMaxed;
		return [
			offCharacter * u * none,
			offCharacter * u * (1 - none - c6) + (1 - offCharacter),
			offCharacter * (poolMaxed + u * c6)
		];
	};

	// Key: ((4★s so far · 8^u + trio copies, sorted, one base-8 digit each) · 2 + guarantee) · hard
	// + pity. A refund is at most 5 per 4★.
	type States = Map<number, Float64Array>;
	const T = 8 ** unmaxed;
	const keyOf = (k: number, g: number, trio: number[], n: number) =>
		((n * T + trio.reduce((code, c, j) => code + c * 8 ** j, 0)) * 2 + g) * hard + k;
	const add = (m: States, key: number, n: number, src: Float64Array, w: number, by: number) => {
		if (!w) return;
		let a = m.get(key);
		if (!a) m.set(key, (a = new Float64Array(5 * n + 1)));
		for (let i = 0; i < src.length; i++) if (src[i]) a[i + by] += w * src[i];
	};
	let states: States = new Map();
	const pi = stationary4(banner);
	const starts = trioStart.length
		? trioStart.map((x) => ({ copies: [...x.copies].sort((a, b) => a - b), p: x.p }))
		: [{ copies: Array<number>(unmaxed).fill(0), p: 1 }];
	for (const { copies, p } of starts) {
		if (copies.length !== unmaxed) throw new Error('Trio start: one count per unmaxed member');
		for (let k = 0; k < hard; k++) {
			for (let g = 0; g < 2; g++)
				add(states, keyOf(k, g, copies, 0), 0, Float64Array.of(1), p * pi[k * 2 + g], 0);
		}
	}
	const maxed = FEATURED_4 - unmaxed;
	for (let l = 0; l < L; l++) {
		const next: States = new Map();
		for (const [key, d] of states) {
			const k = key % hard;
			const g = Math.floor(key / hard) % 2;
			const code = Math.floor(key / hard / 2) % T;
			const n = Math.floor(key / hard / 2 / T);
			const trio = Array.from({ length: unmaxed }, (_, j) => Math.floor(code / 8 ** j) % 8);
			const r = rate4(banner, k + 1);
			if (r < 1) add(next, keyOf(k + 1, g, trio, n), n, d, 1 - r, 0);
			const pf = g ? 1 : featured;
			if (banner === 'weapon')
				add(next, keyOf(0, 0, trio, n + 1), n + 1, d, r * pf, STARGLITTER.weapon4);
			else {
				const share = (r * pf) / FEATURED_4;
				add(next, keyOf(0, 0, trio, n + 1), n + 1, d, share * maxed, value(COPIES_TO_C6));
				trio.forEach((c, j) => {
					const t2 = [...trio];
					t2[j] = Math.min(c + 1, COPIES_TO_C6);
					t2.sort((a, b) => a - b);
					add(next, keyOf(0, 0, t2, n + 1), n + 1, d, share, value(c));
				});
			}
			offValues(n).forEach((w, i) =>
				add(next, keyOf(0, 1, trio, n + 1), n + 1, d, r * (1 - pf) * w, [0, 2, 5][i])
			);
		}
		states = next;
	}
	const out = new Float64Array(5 * L + 1);
	const ends = new Map<string, number>();
	for (const [key, d] of states) {
		let mass = 0;
		d.forEach((x, i) => {
			out[i] += x;
			mass += x;
		});
		const code = Math.floor(key / hard / 2) % T;
		const copies = Array.from({ length: unmaxed }, (_, j) => Math.floor(code / 8 ** j) % 8);
		const k = copies.join();
		ends.set(k, (ends.get(k) ?? 0) + mass);
	}
	return { refund: out, trio: ends };
}

/**
 * The Chronicled Wish's refund after L pulls: a walk over 4★ pity and the copies pulled of each
 * unmaxed character on the wish's list of `size` (sorted, capped at C6), exact. Every 4★ is a
 * weapon or one of the list's characters, uniformly; there is no 4★ guarantee. Only small lists are
 * practical (8^unmaxed copy codes).
 */
export function fourStarOracleChronicled(size: number, t: number, L: number): Float64Array {
	const { hard, offCharacter } = FOUR_STAR.chronicled;
	const maxed = maxedCount(size, t);
	const unmaxed = size - maxed;
	const T = 8 ** unmaxed;
	const value = (copies: number) =>
		STARGLITTER.char4[copies === 0 ? 0 : copies < COPIES_TO_C6 ? 1 : 2];
	const keyOf = (k: number, list: number[]) =>
		list.reduce((code, c, j) => code + c * 8 ** j, 0) * hard + k;
	const len = 5 * L + 1;
	const add = (
		m: Map<number, Float64Array>,
		key: number,
		src: Float64Array,
		w: number,
		by: number
	) => {
		if (!w) return;
		let a = m.get(key);
		if (!a) m.set(key, (a = new Float64Array(len)));
		for (let i = 0; i + by < len; i++) if (src[i]) a[i + by] += w * src[i];
	};
	const pi = stationary4('chronicled');
	let states = new Map<number, Float64Array>();
	const none = Array<number>(unmaxed).fill(0);
	for (let k = 0; k < hard; k++) {
		const a = new Float64Array(len);
		a[0] = pi[k * 2];
		states.set(keyOf(k, none), a);
	}
	for (let l = 0; l < L; l++) {
		const next = new Map<number, Float64Array>();
		for (const [key, d] of states) {
			const k = key % hard;
			const code = Math.floor(key / hard) % T;
			const list = Array.from({ length: unmaxed }, (_, j) => Math.floor(code / 8 ** j) % 8);
			const r = rate4('chronicled', k + 1);
			if (r < 1) add(next, keyOf(k + 1, list), d, 1 - r, 0);
			add(next, keyOf(0, list), d, r * (1 - offCharacter), STARGLITTER.weapon4);
			const share = (r * offCharacter) / size;
			add(next, keyOf(0, list), d, share * maxed, STARGLITTER.char4[2]);
			list.forEach((c, j) => {
				const l2 = [...list];
				l2[j] = Math.min(c + 1, COPIES_TO_C6);
				l2.sort((a, b) => a - b);
				add(next, keyOf(0, l2), d, share, value(c));
			});
		}
		states = next;
	}
	const out = new Float64Array(len);
	for (const d of states.values()) d.forEach((x, i) => (out[i] += x));
	return out;
}

/**
 * The refund after L pulls at t = 1, where every 4★ pays by its type alone (featured, off-banner
 * character, off-banner weapon): a walk over 4★ pity and the guarantee, exact and fast for any L.
 */
export function fourStarOracleMaxed(banner: PityBanner, L: number): Float64Array {
	const { hard, featured, offCharacter } = FOUR_STAR[banner];
	/** The state after an off-banner 4★: guaranteed featured, unless the banner has none. */
	const afterOff = featured > 0 ? 1 : 0;
	const feat = banner === 'weapon' ? STARGLITTER.weapon4 : STARGLITTER.char4[2];
	const pi = stationary4(banner);
	const size = 5 * L + 1;
	// Index k · 2 + g, as in stationary4.
	let states = Array.from({ length: 2 * hard }, (_, i) => {
		const a = new Float64Array(size);
		a[0] = pi[i];
		return a;
	});
	for (let l = 0; l < L; l++) {
		const next = Array.from({ length: 2 * hard }, () => new Float64Array(size));
		for (let k = 0; k < hard; k++) {
			const r = rate4(banner, k + 1);
			for (let g = 0; g < 2; g++) {
				const pf = g ? 1 : featured;
				const off = r * (1 - pf);
				states[k * 2 + g].forEach((x, i) => {
					if (!x) return;
					if (r < 1) next[(k + 1) * 2 + g][i] += x * (1 - r);
					next[0][i + feat] += x * r * pf;
					next[afterOff][i + STARGLITTER.char4[2]] += x * off * offCharacter;
					next[afterOff][i + STARGLITTER.weapon4] += x * off * (1 - offCharacter);
				});
			}
		}
		states = next;
	}
	const out = new Float64Array(size);
	for (const d of states) d.forEach((x, i) => (out[i] += x));
	return out;
}
