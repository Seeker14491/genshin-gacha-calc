// Monte Carlo reference simulator (PLAN.md §6). Pull by pull, with no decomposition: both banners'
// 5★ and 4★ pity, every 5★ and 4★ item with its real owner, and the Starglitter balance. A pull is
// funded by fates and by Starglitter that has already arrived, so a milestone's requirement is the
// largest "5 × pulls so far − refunds received before the pull" up to it.
//
// The engine's own pieces it reuses are the per-pull rates, the 4★ stationary start (the player
// does not enter 4★ pity, so both share that prior) and the weapon policy (the resolved strategy,
// then min-E). Everything that composes them is independent.
import { counterPrior, radianceRates, type Counter } from '../engine/model/character';
import { COPIES_TO_C6, FOUR_STAR, POOLS, STARGLITTER, type Banner } from '../engine/model/params';
import { rate } from '../engine/model/pity';
import { maxedCount, rate4, stationary4 } from '../engine/model/starglitter';
import { minEDecision, type Decision, type Item, type WeaponState } from '../engine/model/weapon';
import type { ResolvedObjective } from '../engine/plan/kernels';
import { milestoneCount, type NormalizedPlan } from '../engine/plan/normalize';

export interface SimResult {
	runs: number;
	/** Per milestone: histogram of the pulls at which it is reached. */
	pulls: Float64Array[];
	/** Per milestone: histogram of its Starglitter requirement. */
	requirement: Float64Array[];
}

/** sfc32: small, fast and statistically sound for Monte Carlo. Returns uniforms in [0, 1). */
export function rng(seed: number): () => number {
	let a = 0x9e3779b9;
	let b = 0x243f6a88;
	let c = 0xb7e15162;
	let d = seed >>> 0;
	const next = () => {
		const t = (((a + b) | 0) + d) | 0;
		d = (d + 1) | 0;
		a = b ^ (b >>> 9);
		b = (c + (c << 3)) | 0;
		c = (c << 21) | (c >>> 11);
		c = (c + t) | 0;
		return (t >>> 0) / 4294967296;
	};
	for (let i = 0; i < 16; i++) next();
	return next;
}

/** Index drawn from a discrete distribution. */
function draw(u: number, p: ArrayLike<number>): number {
	for (let i = 0; i < p.length - 1; i++) {
		if (u < p[i]) return i;
		u -= p[i];
	}
	return p.length - 1;
}

const MAXED = 1000;

/** Refund of a character copy by the copies already owned. */
const copyRefund = (table: readonly number[], copies: number) =>
	table[copies === 0 ? 0 : copies < COPIES_TO_C6 ? 1 : 2];

export function simulate(
	plan: NormalizedPlan,
	objectives: ResolvedObjective[],
	t: number,
	runs: number,
	seed = 1
): SimResult {
	const R = rng(seed);
	const counts = objectives.map(milestoneCount);
	// Every interval is at most 90 pulls and a character objective needs at most 2 × copies 5★s.
	let bound = 100;
	for (const o of objectives)
		bound += 90 * (o.kind === 'character' ? 2 * o.copies : 2 * (o.a + o.b) + 2);
	const pulls = counts.flatMap((n) => Array.from({ length: n }, () => new Float64Array(bound + 1)));
	const requirement = counts.flatMap((n) =>
		Array.from({ length: n }, () => new Float64Array(STARGLITTER.perFate * bound + 1))
	);
	const offsets: number[] = [];
	counts.reduce((acc, n) => (offsets.push(acc), acc + n), 0);

	const r2 = radianceRates(plan.counter2Win);
	const prior = counterPrior(plan.counter2Win, plan.start.character.guaranteed);
	const st4 = { character: stationary4('character'), weapon: stationary4('weapon') };
	const M8 = maxedCount(POOLS.standard5, t);
	const M3 = maxedCount(POOLS.featured4, t);
	const M45 = maxedCount(POOLS.offBanner4, t);
	const standard = new Int32Array(POOLS.standard5);
	const pool = new Int32Array(POOLS.offBanner4);
	const trio = new Int32Array(POOLS.featured4);

	for (let run = 0; run < runs; run++) {
		standard.fill(0);
		standard.fill(MAXED, 0, M8);
		pool.fill(0);
		pool.fill(MAXED, 0, M45);
		let charPity = plan.start.character.pity;
		let charG = plan.start.character.guaranteed;
		let counter: Counter =
			plan.start.character.counter === 'unknown'
				? (draw(R(), prior) as Counter)
				: plan.start.character.counter;
		let weaponPity = plan.start.weapon.pity;
		let weaponG = plan.start.weapon.guaranteed;
		const four = (['character', 'weapon'] as const).map((b) => {
			const i = draw(R(), st4[b]);
			return { k: i >> 1, g: (i & 1) === 1 };
		});
		let n = 0;
		let received = 0;
		let need = 0;

		/** One pull on `banner`; returns true when it is a 5★. Settles any 4★. */
		const pull = (banner: Banner, pity: number): boolean => {
			n++;
			need = Math.max(need, STARGLITTER.perFate * n - received);
			const s4 = four[banner === 'character' ? 0 : 1];
			s4.k++;
			if (R() < rate(banner, pity)) return true;
			if (R() >= rate4(banner, s4.k)) return false;
			s4.k = 0;
			const c = FOUR_STAR[banner];
			if (s4.g || R() < c.featured) {
				s4.g = false;
				if (banner === 'weapon') received += STARGLITTER.weapon4;
				else {
					const i = Math.floor(R() * POOLS.featured4);
					received += copyRefund(STARGLITTER.char4, trio[i]);
					trio[i]++;
				}
				return false;
			}
			s4.g = true;
			if (R() < c.offCharacter) {
				const i = Math.floor(R() * POOLS.offBanner4);
				received += copyRefund(STARGLITTER.char4, pool[i]);
				pool[i]++;
			} else received += STARGLITTER.weapon4;
			return false;
		};

		const record = (oi: number, m: number) => {
			pulls[offsets[oi] + m][n]++;
			requirement[offsets[oi] + m][need]++;
		};

		objectives.forEach((o, oi) => {
			if (o.kind === 'character') {
				trio.fill(0);
				trio.fill(MAXED, 0, M3);
				let copies = 0;
				while (copies < o.copies) {
					charPity++;
					if (!pull('character', charPity)) continue;
					charPity = 0;
					let featured: boolean;
					if (charG || counter === 3) {
						featured = true;
						if (!charG) counter = 1;
						charG = false;
					} else {
						const u = R();
						if (u < 0.5) {
							featured = true;
							counter = Math.max(counter - 1, 0) as Counter;
						} else if (u < 0.5 + 0.5 * r2[counter]) {
							featured = true;
							counter = 1;
						} else {
							featured = false;
							counter = (counter + 1) as Counter;
							charG = true;
						}
					}
					if (featured) {
						copies++;
						const level = o.current + copies;
						record(oi, copies - 1);
						received += STARGLITTER.char5[level === 0 ? 0 : 1];
					} else {
						const i = Math.floor(R() * POOLS.standard5);
						received += copyRefund(STARGLITTER.char5, standard[i]);
						standard[i]++;
					}
				}
				return;
			}
			let s: WeaponState = { a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: weaponG };
			let d: Decision | null = null;
			while (s.a > 0 || s.b > 0) {
				// Before the objective's first 5★: the held chart until the switch pity, then the switch.
				const dec =
					d ??
					(o.strategy.to && weaponPity >= o.strategy.switchAt ? o.strategy.to : o.strategy.hold);
				weaponPity++;
				if (!pull('weapon', weaponPity)) continue;
				weaponPity = 0;
				let item: Item;
				const other = dec.chart === 'A' ? 'B' : 'A';
				if (dec.fp === 1) item = dec.chart;
				else if (s.g) item = R() < 0.5 ? dec.chart : other;
				else {
					const u = R();
					item = u < 0.375 ? dec.chart : u < 0.75 ? other : 'S';
				}
				const next: WeaponState = {
					a: item === 'A' ? Math.max(0, s.a - 1) : s.a,
					b: item === 'B' ? Math.max(0, s.b - 1) : s.b,
					fp: item === dec.chart ? 0 : 1,
					chart: dec.chart,
					g: item === 'S'
				};
				if (next.a < s.a) record(oi, o.a - next.a - 1);
				if (next.b < s.b) record(oi, o.a + (o.b - next.b) - 1);
				if (o.b > 0 && next.a === 0 && next.b === 0) record(oi, o.a + o.b);
				received += STARGLITTER.weapon5;
				s = next;
				d = minEDecision(s);
			}
			weaponG = s.g;
		});
	}
	return { runs, pulls, requirement };
}

/** P(reached within N pulls) for N = 0 … length − 1. */
export function cdfOf(hist: Float64Array, runs: number, length: number): Float64Array {
	const out = new Float64Array(length);
	let s = 0;
	for (let N = 0; N < length; N++) {
		s += N < hist.length ? hist[N] : 0;
		out[N] = s / runs;
	}
	return out;
}

/** P(requirement ≤ 5F + leftover) for F = 0 … length − 1. */
export function fateCdfOf(
	hist: Float64Array,
	runs: number,
	length: number,
	leftover: number
): Float64Array {
	const out = new Float64Array(length);
	let s = 0;
	let r = 0;
	for (let F = 0; F < length; F++) {
		const W = STARGLITTER.perFate * F + leftover;
		for (; r <= W && r < hist.length; r++) s += hist[r];
		out[F] = s / runs;
	}
	return out;
}
