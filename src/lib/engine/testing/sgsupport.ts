// Test oracle for the Starglitter support (PLAN.md §6.4): a pull-by-pull search over every outcome
// with positive probability, for short plans of character objectives, single weapons (R1) and
// Chronicled cards (one item or several, which min-E designates). Unlike `support-sg.ts` it bounds nothing. 5★ and 4★ pity, the 4★ guarantee, the
// 4★/5★ collision (a 5★ pushes a due 4★ to the next pull) and the copies owned in every pool are
// tracked pull by pull, across objectives and banners, and each 4★ may be any character or weapon
// its type allows. Only the outcome tables and rates come from the model. Its pools are the model's:
// each Chronicled objective's wish has its own 5★ and 4★ characters, fresh, and the weapon banner's
// 4★ characters are the character banner's off-banner ones and the current trio, fresh with each
// character objective not linked to the previous one's phase (its copies there are kept apart, which
// only lowers refunds). The worst case
// puts the plan's other character targets in every 5★ pool as unowned members, in place of
// non-target ones (the support's world; see `support-sg.ts`), the best case none. A Chronicled
// card's own targets are never in its pool: a 5★ that is one of them is that target's copy.
//
// A milestone's requirement R is the largest (5 × pulls so far − refunds received) over the 5★ pulls
// up to it. R = max(R so far, d + rise) where the rise ahead does not depend on the deficit d, so the
// worst case is a max-plus recursion over states alone. The best case takes every 5★ on its first
// pull: any other pull costs 5 and refunds at most 5, so it never lowers R.
import { characterOutcomes, radianceRates, type Counter } from '../model/character';
import { chronicledMove, chronicledOutcomes } from '../model/chronicled';
import {
	COPIES_TO_C6,
	eventPools,
	FEATURED_4,
	FOUR_STAR,
	STARGLITTER,
	type EventPools,
	type PityBanner
} from '../model/params';
import { rate } from '../model/pity';
import { maxedCount, rate4, targetCopyRefund } from '../model/starglitter';
import { weaponOutcomes } from '../model/weapon';

export type OracleObjective =
	/** `samePhase`: on the previous character objective's phase, so it keeps the trio's copies. */
	| { kind: 'character'; current: number; target: number; samePhase?: boolean }
	| { kind: 'weapon'; fatePoint: boolean }
	| {
			kind: 'chronicled';
			path: 'character' | 'weapon';
			targets: { current: number; target: number }[];
			/** A Fate Point toward target `toward` (default 0). */
			fatePoint: boolean;
			toward?: number;
			characters5: number;
			/** The wish's 5★ weapons, read on a weapon path with several targets (default 5). */
			weapons5?: number;
			characters4: number;
	  };

/** Copies an objective's targets need in all. */
const copiesOf = (o: OracleObjective) =>
	o.kind === 'weapon'
		? 1
		: o.kind === 'chronicled'
			? o.targets.reduce((a, x) => a + x.target - x.current, 0)
			: o.target - o.current;

/** Milestones of an objective: its copies, and the completion with several targets. */
const milestonesOf = (o: OracleObjective) =>
	copiesOf(o) + (o.kind === 'chronicled' && o.targets.length > 1 ? 1 : 0);

/** Character targets of an objective. */
const ownTargets = (o: OracleObjective) =>
	o.kind === 'character'
		? 1
		: o.kind === 'chronicled' && o.path === 'character'
			? o.targets.length
			: 0;

export interface OracleSpec {
	start: {
		charPity: number;
		guaranteed: boolean;
		counter: Counter;
		weaponPity: number;
		weaponGuaranteed: boolean;
		chronicledPity?: number;
	};
	objectives: OracleObjective[];
	t: number;
	counter2Win: number;
	/** The Event pools; the defaults when left out. */
	pools?: EventPools;
}

const BANNERS: PityBanner[] = ['character', 'weapon', 'chronicled'];
type Triple<T> = [T, T, T];

interface State {
	/** Objective, and copies so far in it (characters). */
	i: number;
	k: number;
	/** A Chronicled card: its targets' levels, and the target its Fate Point is toward. */
	lv: number[];
	tw: number;
	g: boolean;
	c: Counter;
	/** Weapon or Chronicled objective: Fate Point; the weapon banner's featured guarantee. */
	fp: 0 | 1;
	wg: boolean;
	/**
	 * By banner: pulls since the last 5★ and since the last 4★ (−1 until the plan first pulls there:
	 * then the 4★ process starts anywhere in its stationary state), and the 4★ guarantee.
	 */
	pity: Triple<number>;
	k4: Triple<number>;
	g4: Triple<boolean>;
	/** Copies of each unmaxed featured 4★ of the current character banner, sorted. */
	trio: number[];
	/** Unowned unmaxed off-banner 4★ characters, and those only the weapon banner gives: the
	 * current trio's, apart from the character banner's copies of them. */
	pool: number;
	extra: number;
	/** Copies of each unmaxed standard 5★, sorted. */
	std: number[];
	/** The current Chronicled wish: copies of each unmaxed other 5★ character, sorted, and its
	 * unowned unmaxed 4★ characters. */
	others: number[];
	list: number;
}

/** A pull's outcome: its refund, the state after it, and the milestones it reaches. */
interface Move {
	refund: number;
	next: State;
	reached: number[];
}

/** Owned copies after one more of a member with `c` copies, and that copy's refund. */
function addCopy(list: number[], j: number, values: readonly number[]): [number[], number] {
	const c = list[j];
	const refund = values[c === 0 ? 0 : c < COPIES_TO_C6 ? 1 : 2];
	const next = [...list];
	next[j] = Math.min(c + 1, COPIES_TO_C6);
	return [next.sort((a, b) => a - b), refund];
}

/** Each distinct choice of member (equal copy counts are interchangeable). */
const choices = (list: number[]) => list.flatMap((c, j) => (j > 0 && list[j - 1] === c ? [] : [j]));

/** rMin and rMax (Starglitter) of every milestone, in plan order. */
export function sgSupportOracle(spec: OracleSpec): { rMin: number; rMax: number }[] {
	const { objectives } = spec;
	const total = objectives.reduce((a, o) => a + milestonesOf(o), 0);
	const targets = objectives.reduce((a, o) => a + ownTargets(o), 0);
	const fresh = search(spec, false);
	const relaxed = targets > 1 ? search(spec, true) : fresh;
	return Array.from({ length: total }, (_, m) => ({
		rMin: fresh.bestCase(fresh.s0, m),
		rMax: relaxed.worst(relaxed.s0, m)
	}));
}

/**
 * The search with, when `relaxed`, unowned members in place of non-target ones in every 5★ pool, which
 * the slider's share then covers the rest of: the plan's character targets but the objective's own,
 * in the worst case.
 */
function search(spec: OracleSpec, relaxed: boolean) {
	const { objectives, t, pools = eventPools() } = spec;
	const r = radianceRates(spec.counter2Win);
	const unmaxedTrio = FEATURED_4 - maxedCount(FEATURED_4, t);
	const maxedTrio = unmaxedTrio < FEATURED_4;
	const targets = objectives.reduce((a, o) => a + ownTargets(o), 0);
	/** Maxed members of a 5★ pool of `size` for an objective with `own` character targets. */
	const maxed5 = (size: number, own = 1) =>
		maxedCount(Math.max(0, size - (relaxed ? targets - own : 0)), t);
	const maxedStd = maxed5(pools.standard5) > 0;
	/** The next character objective from i on is linked to the phase before it: the trio carries. */
	const linkedNext = (i: number) =>
		objectives.slice(i).find((o) => o.kind === 'character')?.samePhase === true;
	const milestoneBase: number[] = [];
	objectives.reduce((base, o) => {
		milestoneBase.push(base);
		return base + milestonesOf(o);
	}, 0);

	/**
	 * The state at the start of objective i. What no objective from i on reads (a banner's pity, the
	 * pools of banners left behind) is reset, so states that differ only there are searched once.
	 */
	const enter = (s: State, i: number): State => {
		const ahead = objectives.slice(i);
		const later = (b: PityBanner) => ahead.some((o) => o.kind === b);
		const event = later('character') || later('weapon');
		const used = BANNERS.map(later);
		const clean: State = {
			...s,
			i,
			k: 0,
			lv: [],
			tw: 0,
			g: later('character') && s.g,
			c: later('character') ? s.c : spec.start.counter,
			fp: 0,
			wg: later('weapon') && s.wg,
			pity: s.pity.map((v, b) => (used[b] ? v : 0)) as Triple<number>,
			k4: s.k4.map((v, b) => (used[b] ? v : -1)) as Triple<number>,
			g4: s.g4.map((v, b) => used[b] && v) as Triple<boolean>,
			trio: linkedNext(i) ? s.trio : [],
			pool: event ? s.pool : 0,
			extra: event ? s.extra : 0,
			std: later('character') ? s.std : [],
			others: [],
			list: 0
		};
		const o = objectives[i];
		if (!o) return clean;
		// A new trio, which the weapon banner gives too, unless linked to the one before.
		if (o.kind === 'character')
			return o.samePhase
				? clean
				: { ...clean, trio: Array(unmaxedTrio).fill(0), extra: unmaxedTrio };
		if (o.kind === 'weapon') return { ...clean, fp: o.fatePoint ? 1 : 0 };
		const size = o.characters5 - o.targets.length;
		return {
			...clean,
			lv: o.targets.map((x) => x.current),
			fp: o.fatePoint ? 1 : 0,
			tw: o.fatePoint ? (o.toward ?? 0) : 0,
			others: o.path === 'character' ? Array(size - maxed5(size, ownTargets(o))).fill(0) : [],
			list: o.characters4 - maxedCount(o.characters4, t)
		};
	};
	const bannerOf = (s: State) => BANNERS.indexOf(objectives[s.i].kind);
	/** A copy of the pair with banner b's entry replaced. */
	const set = <T>(triple: Triple<T>, b: number, v: T): Triple<T> => {
		const out: Triple<T> = [...triple];
		out[b] = v;
		return out;
	};

	const fiveStars = (s: State): Move[] => {
		const o = objectives[s.i];
		const b = bannerOf(s);
		const banner = BANNERS[b];
		const base: State = {
			...s,
			pity: set(s.pity, b, 0),
			k4: set(s.k4, b, Math.min(s.k4[b] + 1, FOUR_STAR[banner].hard))
		};
		const moves: Move[] = [];
		if (o.kind === 'chronicled') {
			const n = o.targets.length;
			const items = n > 1 ? (o.path === 'character' ? o.characters5 : (o.weapons5 ?? 5)) : 2;
			const left = s.lv.map((lv, j) => Math.max(0, o.targets[j].target - lv));
			const mv = chronicledMove(items, left, s.fp, s.tw);
			// The targets' milestones start here, each after the copies of those before it.
			const at = o.targets.map((_, j) =>
				o.targets.slice(0, j).reduce((a, x) => a + x.target - x.current, milestoneBase[s.i])
			);
			for (const x of chronicledOutcomes(items, n, mv)) {
				const after: State = {
					...base,
					fp: x.item === mv.designated ? 0 : 1,
					tw: x.item === mv.designated ? 0 : mv.designated
				};
				if (x.item >= 0) {
					// One of the card's items, maybe one it has finished: its copy pays by its level.
					const lv = s.lv.slice();
					lv[x.item]++;
					const L = lv[x.item];
					const refund =
						o.path === 'weapon'
							? STARGLITTER.weapon5
							: STARGLITTER.char5[L === 0 ? 0 : L <= 6 ? 1 : 2];
					const reached: number[] = [];
					const x0 = o.targets[x.item];
					if (L <= x0.target) reached.push(at[x.item] + L - x0.current - 1);
					const done = lv.every((v, j) => v >= o.targets[j].target);
					if (done && n > 1 && reached.length) reached.push(milestoneBase[s.i] + copiesOf(o));
					moves.push({
						refund,
						next: done && reached.length ? enter(after, s.i + 1) : { ...after, lv },
						reached
					});
					continue;
				}
				// A miss: another weapon, or any 5★ character of the wish the card doesn't want.
				if (o.path === 'weapon') {
					moves.push({ refund: STARGLITTER.weapon5, next: after, reached: [] });
					continue;
				}
				for (const j of choices(s.others)) {
					const [others, refund] = addCopy(s.others, j, STARGLITTER.char5);
					moves.push({ refund, next: { ...after, others }, reached: [] });
				}
				const size = o.characters5 - n;
				if (maxed5(size, ownTargets(o)) > 0)
					moves.push({ refund: STARGLITTER.char5[2], next: after, reached: [] });
			}
		} else if (o.kind === 'character') {
			for (const x of characterOutcomes({ guaranteed: s.g, counter: s.c }, r)) {
				const after = { ...base, g: x.next.guaranteed, c: x.next.counter };
				if (x.featured) {
					const k = s.k + 1;
					const refund = targetCopyRefund(o.current + k);
					const done = k === o.target - o.current;
					moves.push({
						refund,
						next: done ? enter(after, s.i + 1) : { ...after, k },
						reached: [milestoneBase[s.i] + k - 1]
					});
					continue;
				}
				// A lost 50/50: any unmaxed standard 5★ (new, C1–C6 or beyond), or a maxed one.
				for (const j of choices(s.std)) {
					const [std, refund] = addCopy(s.std, j, STARGLITTER.char5);
					moves.push({ refund, next: { ...after, std }, reached: [] });
				}
				if (maxedStd) moves.push({ refund: STARGLITTER.char5[2], next: after, reached: [] });
			}
		} else {
			for (const x of weaponOutcomes({ fp: s.fp, chart: 'A' }, s.wg)) {
				const after: State = { ...base, fp: x.item === 'A' ? 0 : 1, wg: x.item === 'S' };
				moves.push({
					refund: STARGLITTER.weapon5,
					next: x.item === 'A' ? enter(after, s.i + 1) : after,
					reached: x.item === 'A' ? [milestoneBase[s.i]] : []
				});
			}
		}
		return moves;
	};

	const otherPulls = (s: State): Move[] => {
		const b = bannerOf(s);
		const banner = BANNERS[b];
		if (rate(banner, s.pity[b] + 1) >= 1) return [];
		const base: State = { ...s, pity: set(s.pity, b, s.pity[b] + 1) };
		const moves: Move[] = [];
		const r4 = rate4(banner, s.k4[b] + 1);
		if (r4 < 1)
			moves.push({
				refund: 0,
				next: { ...base, k4: set(s.k4, b, s.k4[b] + 1) },
				reached: []
			});
		const got = { ...base, k4: set(s.k4, b, 0) };
		if (banner === 'chronicled') {
			// No featured 4★s: a weapon, or a new character of the wish's list (an owned one pays at
			// least what a weapon pays, so the weapon stands in for it).
			moves.push({ refund: STARGLITTER.weapon4, next: got, reached: [] });
			if (s.list > 0) moves.push({ refund: 0, next: { ...got, list: s.list - 1 }, reached: [] });
			return moves;
		}
		// Featured: a trio character on the character banner, a weapon on the weapon banner.
		const featured = { ...got, g4: set(s.g4, b, false) };
		if (b === 1) moves.push({ refund: STARGLITTER.weapon4, next: featured, reached: [] });
		else {
			for (const j of choices(s.trio)) {
				const [trio, refund] = addCopy(s.trio, j, STARGLITTER.char4);
				moves.push({ refund, next: { ...featured, trio }, reached: [] });
			}
			if (maxedTrio) moves.push({ refund: STARGLITTER.char4[2], next: featured, reached: [] });
		}
		// Off-banner, unless the 4★ is guaranteed featured: a weapon, or a new off-banner character.
		// An owned one pays at least what a 4★ weapon pays, so the weapon stands in for it.
		if (!s.g4[b]) {
			const off = { ...got, g4: set(s.g4, b, true) };
			moves.push({ refund: STARGLITTER.weapon4, next: off, reached: [] });
			if (s.pool > 0) moves.push({ refund: 0, next: { ...off, pool: s.pool - 1 }, reached: [] });
			if (b === 1 && s.extra > 0)
				moves.push({ refund: 0, next: { ...off, extra: s.extra - 1 }, reached: [] });
		}
		return moves;
	};

	const key = (s: State) =>
		`${s.i},${s.k},${s.lv}.${s.tw},${+s.g}${s.c},${s.fp}${+s.wg},${s.pity},${s.k4},${s.g4.map(Number)},${s.trio},${s.pool}.${s.extra},${s.std}|${s.others},${s.list}`;

	/** Any pity below hard, and either guarantee where there is one. */
	const starts4 = (b: number) =>
		Array.from({ length: FOUR_STAR[BANNERS[b]].hard }, (_, k) =>
			(FOUR_STAR[BANNERS[b]].featured > 0 ? [false, true] : [false]).map((g) => ({ k, g }))
		).flat();
	/** The states a banner's 4★ process may start in, on the first pull there; else null. */
	const started = (s: State): State[] | null => {
		const b = bannerOf(s);
		if (s.k4[b] >= 0) return null;
		return starts4(b).map(({ k, g }) => ({ ...s, k4: set(s.k4, b, k), g4: set(s.g4, b, g) }));
	};

	/** Largest rise of the deficit at a 5★ pull up to milestone m (worst case). */
	const worstMemo = new Map<string, number>();
	const worst = (s: State, m: number): number => {
		const from = started(s);
		if (from) return Math.max(...from.map((x) => worst(x, m)));
		const id = `${m}|${key(s)}`;
		const hit = worstMemo.get(id);
		if (hit !== undefined) return hit;
		let top = -Infinity;
		for (const x of fiveStars(s)) {
			const v = x.reached.includes(m) ? 5 : Math.max(5, 5 - x.refund + worst(x.next, m));
			top = Math.max(top, v);
		}
		for (const x of otherPulls(s)) top = Math.max(top, 5 - x.refund + worst(x.next, m));
		worstMemo.set(id, top);
		return top;
	};
	/** Smallest largest rise up to milestone m (every pull a 5★). */
	const bestMemo = new Map<string, number>();
	const bestCase = (s: State, m: number): number => {
		const from = started(s);
		if (from) return Math.min(...from.map((x) => bestCase(x, m)));
		const id = `${m}|${key(s)}`;
		const hit = bestMemo.get(id);
		if (hit !== undefined) return hit;
		let v = Infinity;
		for (const x of fiveStars(s))
			v = Math.min(v, x.reached.includes(m) ? 5 : Math.max(5, 5 - x.refund + bestCase(x.next, m)));
		bestMemo.set(id, v);
		return v;
	};

	const { start } = spec;
	const s0: State = enter(
		{
			i: 0,
			k: 0,
			lv: [],
			tw: 0,
			g: start.guaranteed,
			c: start.counter,
			fp: 0,
			wg: start.weaponGuaranteed,
			pity: [start.charPity, start.weaponPity, start.chronicledPity ?? 0],
			k4: [-1, -1, -1],
			g4: [false, false, false],
			trio: [],
			pool: pools.offBanner4 - maxedCount(pools.offBanner4, t),
			extra: unmaxedTrio,
			std: Array(pools.standard5 - maxed5(pools.standard5)).fill(0),
			others: [],
			list: 0
		},
		0
	);
	return { s0, worst, bestCase };
}
