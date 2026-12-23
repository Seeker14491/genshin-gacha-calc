// Monte Carlo reference simulator (PLAN.md §6). Pull by pull, with no decomposition: the three
// banners' 5★ and 4★ pity (Character Event, Weapon Event, Chronicled Wish), every 5★ and 4★ item
// with its real owner, and the Starglitter balance. A pull is funded by fates and by Starglitter
// that has already arrived, so a milestone's requirement is the largest "5 × pulls so far − refunds
// received before the pull" up to it.
//
// The engine's own pieces it reuses are the per-pull rates, the 4★ start and the two fixed policies
// (min-E): the Weapon Event's and a Chronicled card's with several targets. The 4★ start is the state entered; when it is Unknown, the engine's prior given the 5★
// pity with tracked 4★s, else the 4★ chain's stationary state (Starglitter mode's prior). Everything
// that composes them is independent. Its pools are the model's: the plan's Event pools (the
// defaults outside Starglitter mode), and a Chronicled objective's wish has its own 5★ and 4★
// characters, fresh for each objective.
//
// Tracked 4★s (PLAN.md §1.8) take a slot on each objective by their role: one of the featured
// characters or weapons, or one of the pool a non-featured 4★ of their type comes from. Each copy is
// counted at the pull that gives it. Only a tracked 4★ weapon needs to know which weapon a 4★ weapon
// is, so that draw is made only then, and a plan without tracked 4★s keeps its random stream.
//
// With 4★ targets (§1.9) a card goes on after its 5★s until every target on it has its copies, those
// from the cards before it included; 5★s that come meanwhile only move the banner's own state. Its
// milestones are the engine's: its 5★ copies, each target's, and its completion.
import { radianceRates, type Counter } from '../engine/model/character';
import {
	COPIES_TO_C6,
	eventPool4,
	eventPoolW4,
	FEATURED_4,
	FEATURED_4W,
	FOUR_STAR,
	STARGLITTER,
	type PityBanner
} from '../engine/model/params';
import { rate } from '../engine/model/pity';
import { maxedCount, rate4, stationary4 } from '../engine/model/starglitter';
import { minEDecision, type Item, type WeaponState } from '../engine/model/weapon';
import { chronicledMove } from '../engine/model/chronicled';
import { fourStarStartState } from '../engine/plan/fourstar';
import {
	chronicledItems,
	milestoneCount,
	targetCount,
	type NormalizedPlan
} from '../engine/plan/normalize';

export interface SimResult {
	runs: number;
	/** Per milestone: histogram of the pulls at which it is reached. */
	pulls: Float64Array[];
	/** Per milestone: histogram of its Starglitter requirement. */
	requirement: Float64Array[];
	/**
	 * Per tracked 4★, at each checkpoint (`fourStarAt`, then the plan's end): the sum over runs of
	 * its copies within that many pulls, and of their squares; and how many runs had c copies, at
	 * count[checkpoint·(cap + 1) + c] with the item's cap, as in the engine's counts, standing
	 * for that many or more.
	 */
	fourStars: { sum: Float64Array; sumSq: Float64Array; cap: number; count: Float64Array }[];
}

/** A tracked 4★'s slot on one objective: which draw gives it, and its index in that draw. */
interface Slot {
	j: number;
	index: number;
}

/**
 * Each objective's tracked 4★s, by the draw that gives them: a featured 4★, a non-featured 4★
 * character (the off-banner pool, or a Chronicled Wish's list) or a non-featured 4★ weapon. Slots
 * are handed out in order, so tracked 4★s sharing a draw get different ones while it has room.
 */
function fourStarSlots(plan: NormalizedPlan) {
	return plan.objectives.map((o, i) => {
		const out = { featured: [] as Slot[], offChar: [] as Slot[], offWeapon: [] as Slot[] };
		const sizes =
			o.kind === 'chronicled'
				? { featured: 1, offChar: o.pool.characters4, offWeapon: o.pool.weapons4 }
				: {
						featured: o.kind === 'weapon' ? FEATURED_4W : FEATURED_4,
						offChar: eventPool4(plan.pools, o.kind),
						offWeapon: eventPoolW4(plan.pools, o.kind)
					};
		plan.fourStars.forEach((f, j) => {
			const role = f.roles[i];
			if (role === 'none') return;
			const draw =
				role === 'featured' ? 'featured' : f.type === 'character' ? 'offChar' : 'offWeapon';
			out[draw].push({ j, index: out[draw].length % sizes[draw] });
		});
		return { ...out, sizes };
	});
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

/** Where a Chronicled target's copies start among its card's milestones. */
const offsetsOf = (o: { targets: { copies: number }[] }, j: number) =>
	o.targets.slice(0, j).reduce((a, x) => a + x.copies, 0);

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
	 * Every Chronicled card is on one wish, the first card's: its 5★ characters (every character
	 * card's targets among them, the rest non-targets with the slider's share maxed) and its 4★
	 * list are shared between the cards, ownership included.
	 */
	sharedWish?: boolean;
	/**
	 * The first character objective's trio is available from the start. Earlier weapon pulls can
	 * give its members even on another phase if they are reruns.
	 */
	trioFromStart?: boolean;
	/** The Chronicled character cards' targets are standard 5★s, in place of non-target ones. */
	standardTargets?: boolean;
	/** Pull counts at which the tracked 4★s' copies are also read, besides the plan's end. */
	fourStarAt?: number[];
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
	const goalsOn = objectives.map((_, i) => plan.goals.filter((g) => g.on === i));
	/** 5★ copies wanted: an objective's milestones but for the completion of one with several targets. */
	const fives = objectives.map((o) => milestoneCount(o) - +(targetCount(o) > 1));
	const counts = objectives.map((o, i) => {
		const goals = goalsOn[i];
		if (!goals.length) return milestoneCount(o);
		const parts = goals.length + +(o.fiveStar !== false);
		return fives[i] + goals.reduce((a, g) => a + g.copies, 0) + +(parts > 1);
	});
	// Every interval is at most 90 pulls, and every copy takes at most two 5★s (a weapon objective
	// one more).
	let bound = 100;
	for (const o of objectives)
		bound +=
			90 *
			(o.kind === 'weapon'
				? 2 * (o.a + o.b) + 2
				: o.kind === 'chronicled'
					? 2 * o.targets.reduce((a, x) => a + x.copies, 0)
					: 2 * o.copies);
	// Nothing bounds a 4★ target's: longer runs count at the end.
	if (plan.goals.length) bound += 10_000;
	const pulls = counts.flatMap((n) => Array.from({ length: n }, () => new Float64Array(bound + 1)));
	const requirement = counts.flatMap((n) =>
		Array.from({ length: n }, () => new Float64Array(STARGLITTER.perFate * bound + 1))
	);
	const offsets: number[] = [];
	counts.reduce((acc, n) => (offsets.push(acc), acc + n), 0);

	const r2 = radianceRates(plan.counter2Win);
	const start = plan.start.character.counter;
	const BANNERS = ['character', 'weapon', 'chronicled'] as const;
	const tracked = plan.fourStars.length > 0;
	/** Each banner's 4★ start: odds over (pity, guarantee), `G` guarantee states per pity. */
	const st4 = BANNERS.map((b) => {
		const { pity, fourStar } = plan.start[b];
		if (!fourStar && !tracked) return { pi: stationary4(b), G: 2 };
		return { pi: fourStarStartState(b, pity, fourStar), G: FOUR_STAR[b].featured > 0 ? 2 : 1 };
	});
	const slots = fourStarSlots(plan);
	const checkpoints = [...(options.fourStarAt ?? []), Infinity];
	const fourStars = plan.fourStars.map((f) => ({
		sum: new Float64Array(checkpoints.length),
		sumSq: new Float64Array(checkpoints.length),
		cap: f.cap,
		count: new Float64Array(checkpoints.length * (f.cap + 1))
	}));
	/** Each tracked 4★'s copies this run, by the pull that gave them. */
	const got = plan.fourStars.map(() => [] as number[]);
	const pools = plan.pools;
	/**
	 * Copies owned of each target character, all objectives' in order (`first[oi]` is objective oi's
	 * first): one for a character objective, a Chronicled card's targets, none for a weapon objective.
	 */
	const first: number[] = [];
	const targets = objectives.reduce(
		(acc, o) => (first.push(acc), acc + (o.kind === 'weapon' ? 0 : targetCount(o))),
		0
	);
	const owned = new Int32Array(targets);
	/** The Chronicled character cards' targets, by their index in `owned`. */
	const cards = objectives.flatMap((o, oi) =>
		o.kind === 'chronicled' && o.path === 'character' ? o.targets.map((_, j) => first[oi] + j) : []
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
	 * which the weapon banner gives too. Each character phase starts its trio at the entered
	 * levels or with the slider's share maxed.
	 */
	const pool = new Int32Array(pools.weapon4);
	const trio = pool.subarray(pools.offBanner4);
	const freshTrio = (levels?: readonly number[]) => {
		if (levels) levels.forEach((c, j) => (trio[j] = c + 1));
		else trio.fill(0).fill(MAXED, 0, maxedTrio);
	};
	const firstTrio = options.trioFromStart
		? objectives.find((o) => o.kind === 'character')?.featured4
		: undefined;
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
		freshTrio(firstTrio);
		let trioGroup = options.trioFromStart ? 0 : -1;
		objectives.forEach((o, oi) => {
			if (o.kind === 'character') owned[first[oi]] = o.current + 1;
			else if (o.kind === 'chronicled')
				o.targets.forEach((x, j) => (owned[first[oi] + j] = x.current + 1));
		});
		wishRest.fill(0).fill(MAXED, 0, maxedCount(wishRest.length, t));
		wishList.fill(0).fill(MAXED, 0, maxedCount(wishList.length, t));
		let charPity = plan.start.character.pity;
		let charG = plan.start.character.guaranteed;
		let counter = (typeof start === 'number' ? start : draw(R(), start)) as Counter;
		let weaponPity = plan.start.weapon.pity;
		let weaponG = plan.start.weapon.guaranteed;
		let chronPity = plan.start.chronicled.pity;
		const four = st4.map(({ pi, G }) => {
			const i = draw(R(), pi);
			return { k: Math.floor(i / G), g: i % G === 1 };
		});
		let n = 0;
		let received = 0;
		let need = 0;
		/** The objective being pulled for. */
		let cur = 0;
		for (const g of got) g.length = 0;
		/** Counts a copy for the tracked 4★s in slot `index` of a draw. */
		const count = (draw: Slot[], index: number) => {
			for (const s of draw) if (s.index === index) got[s.j].push(n);
		};
		/** A draw only a tracked 4★ needs: which of `size` items, when one is in the running. */
		const drawFor = (draw: Slot[], size: number) => {
			if (draw.length) count(draw, Math.floor(R() * size));
		};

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
			const sl = slots[cur];
			if (banner === 'chronicled') {
				// No featured 4★s: a character of the wish's list or a weapon.
				if (R() < c.offCharacter) {
					const i = Math.floor(R() * list4.length);
					received += copyRefund(STARGLITTER.char4, list4[i]);
					list4[i]++;
					count(sl.offChar, i);
				} else {
					received += STARGLITTER.weapon4;
					drawFor(sl.offWeapon, sl.sizes.offWeapon);
				}
				return false;
			}
			if (s4.g || R() < c.featured) {
				s4.g = false;
				if (banner === 'weapon') {
					received += STARGLITTER.weapon4;
					drawFor(sl.featured, FEATURED_4W);
				} else {
					const i = Math.floor(R() * FEATURED_4);
					received += copyRefund(STARGLITTER.char4, trio[i]);
					trio[i]++;
					count(sl.featured, i);
				}
				return false;
			}
			s4.g = true;
			if (R() < c.offCharacter) {
				const i = Math.floor(R() * eventPool4(pools, banner));
				received += copyRefund(STARGLITTER.char4, pool[i]);
				pool[i]++;
				count(sl.offChar, i);
			} else {
				received += STARGLITTER.weapon4;
				drawFor(sl.offWeapon, sl.sizes.offWeapon);
			}
			return false;
		};

		const record = (oi: number, m: number, at = n) => {
			pulls[offsets[oi] + m][Math.min(at, bound)]++;
			requirement[offsets[oi] + m][Math.min(need, STARGLITTER.perFate * bound)]++;
		};

		/** What a Character Event 5★ is, moving the guarantee and the counter: featured or not. */
		const characterFive = (): boolean => {
			if (charG || counter === 3) {
				if (!charG) counter = 1;
				charG = false;
				return true;
			}
			const u = R();
			if (u < 0.5) counter = Math.max(counter - 1, 0) as Counter;
			else if (u < 0.5 + 0.5 * r2[counter]) counter = 1;
			else {
				counter = (counter + 1) as Counter;
				charG = true;
				return false;
			}
			return true;
		};

		/** One pull for a 4★ target alone, on a banner whose 5★s aren't wanted any more. */
		const pullOn = (banner: PityBanner) => {
			if (banner === 'character') {
				if (!pull(banner, ++charPity)) return;
				charPity = 0;
				characterFive();
			} else if (banner === 'weapon') {
				if (!pull(banner, ++weaponPity)) return;
				weaponPity = 0;
				// No course is set: a quarter of the unguaranteed ones are standard.
				weaponG = !weaponG && R() < 0.25;
			} else if (pull(banner, ++chronPity)) chronPity = 0;
		};

		/** The card's targets, after its 5★s: pulls until each has its copies, then their milestones. */
		const finishTargets = (oi: number, start: number) => {
			const goals = goalsOn[oi];
			if (!goals.length) return;
			while (goals.some((g) => got[g.item].length < g.copies)) pullOn(objectives[oi].kind);
			let m = fives[oi];
			// A copy from an earlier card counts from this card's start.
			for (const g of goals)
				for (let c = 0; c < g.copies; c++) record(oi, m++, Math.max(start, got[g.item][c]));
			if (m < counts[oi]) record(oi, m);
		};

		const pullFives = (o: (typeof objectives)[number], oi: number) => {
			if (o.kind === 'chronicled') {
				// A 5★ is the Designated Item or, evenly, one of the wish's other k − 1 items of the
				// path's type: another of the card's targets, or a miss, which gives another card's
				// target (shared wish) or a character no card wants.
				const N = o.targets.length;
				const k = chronicledItems(o);
				const own = Array.from({ length: N }, (_, j) => first[oi] + j);
				const mates = wish ? cards.filter((x) => !own.includes(x)) : [];
				// A weapon path's misses are weapons, and its targets may outnumber the 5★ characters.
				others = wish ? wishRest : freshPool(o.path === 'character' ? o.pool.characters5 - N : 0);
				const left = o.targets.map((x) => x.copies);
				let fp = o.fp;
				let toward = o.toward;
				while (left.some((x) => x > 0)) {
					chronPity++;
					if (!pull('chronicled', chronPity)) continue;
					chronPity = 0;
					const m = chronicledMove(k, left, fp, toward);
					/** The target the 5★ is, or −1 for an item the card doesn't want. */
					let item = -1;
					if (m.fp === 1 || R() < 0.5) item = m.designated;
					else if (N > 1) {
						const i = Math.floor(R() * (k - 1));
						if (i < N - 1) item = i < m.designated ? i : i + 1;
					}
					fp = item === m.designated ? 0 : 1;
					toward = item === m.designated ? 0 : m.designated;
					if (item >= 0) {
						if (left[item] > 0) {
							left[item]--;
							record(oi, offsetsOf(o, item) + o.targets[item].copies - left[item] - 1);
							if (N > 1 && !goalsOn[oi].length && left.every((x) => x === 0))
								record(oi, milestoneCount(o) - 1);
						}
						received +=
							o.path === 'weapon'
								? STARGLITTER.weapon5
								: copyRefund(STARGLITTER.char5, owned[own[item]]++);
						continue;
					}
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
			if (o.trioGroup !== undefined && o.trioGroup !== trioGroup) {
				trioGroup = o.trioGroup;
				freshTrio(o.featured4);
			}
			if (o.kind === 'character') {
				let copies = 0;
				while (copies < o.copies) {
					charPity++;
					if (!pull('character', charPity)) continue;
					charPity = 0;
					if (characterFive()) {
						copies++;
						record(oi, copies - 1);
						received += copyRefund(STARGLITTER.char5, owned[first[oi]]++);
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
				if (o.b > 0 && !goalsOn[oi].length && next.a === 0 && next.b === 0) record(oi, o.a + o.b);
				received += STARGLITTER.weapon5;
				s = next;
				dec = minEDecision(s);
			}
			weaponG = s.g;
		};

		objectives.forEach((o, oi) => {
			cur = oi;
			const start = n;
			if (o.kind === 'chronicled') list4 = wish ? wishList : freshPool(o.pool.characters4);
			if (o.fiveStar !== false) pullFives(o, oi);
			finishTargets(oi, start);
		});
		got.forEach((at, j) =>
			checkpoints.forEach((N, c) => {
				let x = 0;
				for (const pull of at) if (pull <= N) x++;
				const t = fourStars[j];
				t.sum[c] += x;
				t.sumSq[c] += x * x;
				t.count[c * (t.cap + 1) + Math.min(x, t.cap)]++;
			})
		);
	}
	return { runs, pulls, requirement, fourStars };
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
