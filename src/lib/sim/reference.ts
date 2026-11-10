// Monte Carlo reference simulator (PLAN.md §6). Pull by pull, with no decomposition: the three
// banners' 5★ and 4★ pity (Character Event, Weapon Event, Chronicled Wish), every 5★ and 4★ item
// with its real owner, and the Starglitter balance. A pull is funded by fates and by Starglitter
// that has already arrived, so a milestone's requirement is the largest "5 × pulls so far − refunds
// received before the pull" up to it.
//
// The engine's own pieces it reuses are the per-pull rates, the 4★ stationary start (the player
// does not enter 4★ pity, so both share that prior) and the weapon policy (min-E). Everything that
// composes them is independent. Its pools are the model's: the plan's Event pools (the defaults
// outside Starglitter mode), and a Chronicled objective's wish has its own 5★ and 4★ characters,
// fresh for each objective.
import { radianceRates, type Counter } from '../engine/model/character';
import {
	COPIES_TO_C6,
	eventPool4,
	eventPools,
	FEATURED_4,
	FOUR_STAR,
	STARGLITTER,
	type PityBanner
} from '../engine/model/params';
import { rate } from '../engine/model/pity';
import { maxedCount, rate4, stationary4 } from '../engine/model/starglitter';
import { minEDecision, type Item, type WeaponState } from '../engine/model/weapon';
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

/**
 * Plans whose objectives share characters, which the model leaves out (PLAN.md §1.7, "Overlapping
 * objectives"), for measuring them. Every target's copies are tracked across the plan, so one a
 * miss or loss gives early makes its own objective's copies pay as duplicates; each objective still
 * counts only its own copies.
 */
export interface SimOptions {
	/**
	 * Every Chronicled card is on one wish, the first card's: its 5★ characters (the character
	 * cards' targets among them, the rest non-targets with the slider's share maxed) and its 4★
	 * list are shared between the cards, ownership included.
	 */
	sharedWish?: boolean;
	/**
	 * Every Event objective is on one phase: the featured trio, on both banners, is kept from the
	 * plan's start, copies included, instead of a fresh one per character objective.
	 */
	samePhase?: boolean;
	/** The Chronicled character cards' targets are standard 5★s, in place of non-target ones. */
	standardTargets?: boolean;
}

export function simulate(
	plan: NormalizedPlan,
	t: number,
	runs: number,
	seed = 1,
	options: SimOptions = {}
): SimResult {
	const R = rng(seed);
	const { objectives } = plan;
	const counts = objectives.map(milestoneCount);
	// Every interval is at most 90 pulls and a character objective needs at most 2 × copies 5★s.
	let bound = 100;
	for (const o of objectives)
		bound += 90 * (o.kind === 'weapon' ? 2 * (o.a + o.b) + 2 : 2 * o.copies);
	const pulls = counts.flatMap((n) => Array.from({ length: n }, () => new Float64Array(bound + 1)));
	const requirement = counts.flatMap((n) =>
		Array.from({ length: n }, () => new Float64Array(STARGLITTER.perFate * bound + 1))
	);
	const offsets: number[] = [];
	counts.reduce((acc, n) => (offsets.push(acc), acc + n), 0);

	const r2 = radianceRates(plan.counter2Win);
	const start = plan.start.character.counter;
	const BANNERS = ['character', 'weapon', 'chronicled'] as const;
	const st4 = BANNERS.map(stationary4);
	const pools = plan.starglitter?.pools ?? eventPools();
	/** Copies owned of each objective's target character. */
	const owned = new Int32Array(objectives.length);
	const cards = objectives.flatMap((o, j) =>
		o.kind === 'chronicled' && o.path === 'character' ? [j] : []
	);
	const firstCard = objectives.find((o) => o.kind === 'chronicled');
	/** The one wish of `sharedWish`: its non-target 5★ characters and its 4★ list. */
	const wish = options.sharedWish && firstCard ? firstCard.pool : null;
	const wishRest = new Int32Array(wish ? Math.max(0, wish.characters5 - cards.length) : 0);
	const wishList = new Int32Array(wish ? wish.characters4 : 0);
	/** Targets among the standard 5★s; `standard` holds the non-target ones. */
	const stdMates = options.standardTargets ? cards : [];
	const standard = new Int32Array(Math.max(0, pools.standard5 - stdMates.length));
	const maxedStd = maxedCount(standard.length, t);
	const maxedTrio = maxedCount(FEATURED_4, t);
	const maxedOff = maxedCount(pools.offBanner4, t);
	/**
	 * The Event 4★ characters: the character banner's off-banner ones first, then the current trio,
	 * which the weapon banner gives too (it gives all of them). Each character objective brings a
	 * fresh trio, with the model's share maxed; so does the plan's start.
	 */
	const pool = new Int32Array(pools.weapon4);
	const trio = pool.subarray(pools.offBanner4);
	const freshTrio = () => trio.fill(0).fill(MAXED, 0, maxedTrio);
	/** The current Chronicled objective's wish: its other 5★ characters and its 4★ characters. */
	let others = new Int32Array(0);
	let list4 = new Int32Array(0);
	/** A fresh pool of `size` characters, round(t · size) of them at C6. */
	const freshPool = (size: number) => {
		const a = new Int32Array(size);
		a.fill(MAXED, 0, maxedCount(size, t));
		return a;
	};

	for (let run = 0; run < runs; run++) {
		standard.fill(0);
		standard.fill(MAXED, 0, maxedStd);
		pool.fill(0);
		pool.fill(MAXED, 0, maxedOff);
		freshTrio();
		objectives.forEach((o, j) => (owned[j] = o.kind === 'weapon' ? 0 : o.current + 1));
		wishRest.fill(0).fill(MAXED, 0, maxedCount(wishRest.length, t));
		wishList.fill(0).fill(MAXED, 0, maxedCount(wishList.length, t));
		let charPity = plan.start.character.pity;
		let charG = plan.start.character.guaranteed;
		let counter = (typeof start === 'number' ? start : draw(R(), start)) as Counter;
		let weaponPity = plan.start.weapon.pity;
		let weaponG = plan.start.weapon.guaranteed;
		let chronPity = plan.start.chronicled.pity;
		const four = st4.map((pi) => {
			const i = draw(R(), pi);
			return { k: i >> 1, g: (i & 1) === 1 };
		});
		let n = 0;
		let received = 0;
		let need = 0;

		/** One pull on `banner`; returns true when it is a 5★. Settles any 4★. */
		const pull = (banner: PityBanner, pity: number): boolean => {
			n++;
			need = Math.max(need, STARGLITTER.perFate * n - received);
			const s4 = four[BANNERS.indexOf(banner)];
			s4.k++;
			if (R() < rate(banner, pity)) return true;
			if (R() >= rate4(banner, s4.k)) return false;
			s4.k = 0;
			const c = FOUR_STAR[banner];
			if (banner === 'chronicled') {
				// No featured 4★s: a character of the wish's list or a weapon.
				if (R() < c.offCharacter) {
					const i = Math.floor(R() * list4.length);
					received += copyRefund(STARGLITTER.char4, list4[i]);
					list4[i]++;
				} else received += STARGLITTER.weapon4;
				return false;
			}
			if (s4.g || R() < c.featured) {
				s4.g = false;
				if (banner === 'weapon') received += STARGLITTER.weapon4;
				else {
					const i = Math.floor(R() * FEATURED_4);
					received += copyRefund(STARGLITTER.char4, trio[i]);
					trio[i]++;
				}
				return false;
			}
			s4.g = true;
			if (R() < c.offCharacter) {
				const i = Math.floor(R() * eventPool4(pools, banner));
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
			if (o.kind === 'chronicled') {
				// A miss gives another card's target (shared wish) or a non-target character.
				const mates = wish ? cards.filter((j) => j !== oi) : [];
				others = wish ? wishRest : freshPool(o.pool.characters5 - 1);
				list4 = wish ? wishList : freshPool(o.pool.characters4);
				let copies = 0;
				let fp = o.fp;
				while (copies < o.copies) {
					chronPity++;
					if (!pull('chronicled', chronPity)) continue;
					chronPity = 0;
					if (fp === 1 || R() < 0.5) {
						copies++;
						fp = 0;
						record(oi, copies - 1);
						received +=
							o.path === 'weapon'
								? STARGLITTER.weapon5
								: copyRefund(STARGLITTER.char5, owned[oi]++);
						continue;
					}
					fp = 1;
					if (o.path === 'weapon') received += STARGLITTER.weapon5;
					else {
						const i = Math.floor(R() * (mates.length + others.length));
						if (i < mates.length) received += copyRefund(STARGLITTER.char5, owned[mates[i]]++);
						else {
							received += copyRefund(STARGLITTER.char5, others[i - mates.length]);
							others[i - mates.length]++;
						}
					}
				}
				return;
			}
			if (o.kind === 'character') {
				if (!options.samePhase) freshTrio();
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
						record(oi, copies - 1);
						received += copyRefund(STARGLITTER.char5, owned[oi]++);
					} else {
						const i = Math.floor(R() * (stdMates.length + standard.length));
						if (i < stdMates.length)
							received += copyRefund(STARGLITTER.char5, owned[stdMates[i]]++);
						else {
							received += copyRefund(STARGLITTER.char5, standard[i - stdMates.length]);
							standard[i - stdMates.length]++;
						}
					}
				}
				return;
			}
			let s: WeaponState = { a: o.a, b: o.b, fp: o.start.fp, chart: o.start.chart, g: weaponG };
			let dec = minEDecision(s);
			while (s.a > 0 || s.b > 0) {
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
				dec = minEDecision(s);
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
