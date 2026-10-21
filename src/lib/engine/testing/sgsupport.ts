// Test oracle for the Starglitter support (PLAN.md §6.4): a pull-by-pull search over every outcome
// with positive probability, for short plans of character objectives and single weapons (R1). Unlike
// `support-sg.ts` it bounds nothing. 5★ and 4★ pity, the 4★ guarantee, the 4★/5★ collision (a 5★
// pushes a due 4★ to the next pull) and the copies owned in every pool are tracked pull by pull,
// across objectives and banners, and each 4★ may be any character or weapon its type allows. Only
// the outcome tables and rates come from the model.
//
// A milestone's requirement R is the largest (5 × pulls so far − refunds received) over the 5★ pulls
// up to it. R = max(R so far, d + rise) where the rise ahead does not depend on the deficit d, so the
// worst case is a max-plus recursion over states alone. The best case takes every 5★ on its first
// pull: any other pull costs 5 and refunds at most 5, so it never lowers R.
import { characterOutcomes, radianceRates, type Counter } from '../model/character';
import { COPIES_TO_C6, FOUR_STAR, POOLS, STARGLITTER, type Banner } from '../model/params';
import { rate } from '../model/pity';
import { maxedCount, rate4, targetCopyRefund } from '../model/starglitter';
import { weaponOutcomes } from '../model/weapon';

export type OracleObjective =
	{ kind: 'character'; current: number; target: number } | { kind: 'weapon'; fatePoint: boolean };

export interface OracleSpec {
	start: {
		charPity: number;
		guaranteed: boolean;
		counter: Counter;
		weaponPity: number;
		weaponGuaranteed: boolean;
	};
	objectives: OracleObjective[];
	t: number;
	counter2Win: number;
}

const BANNERS: Banner[] = ['character', 'weapon'];

interface State {
	/** Objective, and copies so far in it (characters). */
	i: number;
	k: number;
	g: boolean;
	c: Counter;
	/** Weapon objective: Fate Point; the weapon banner's featured guarantee. */
	fp: 0 | 1;
	wg: boolean;
	/** By banner: pulls since the last 5★ and since the last 4★, and the 4★ guarantee. */
	pity: [number, number];
	k4: [number, number];
	g4: [boolean, boolean];
	/** Copies of each unmaxed featured 4★ of the current character banner, sorted. */
	trio: number[];
	/** Unowned unmaxed off-banner 4★ characters. */
	pool: number;
	/** Copies of each unmaxed standard 5★, sorted. */
	std: number[];
}

/** A pull's outcome: its refund, the state after it, and the milestone it reaches, if any. */
interface Move {
	refund: number;
	next: State;
	reached: number | null;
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
	const { objectives, t } = spec;
	const r = radianceRates(spec.counter2Win);
	const unmaxedTrio = POOLS.featured4 - maxedCount(POOLS.featured4, t);
	const maxedTrio = unmaxedTrio < POOLS.featured4;
	const maxedStd = maxedCount(POOLS.standard5, t) > 0;
	const milestoneBase: number[] = [];
	let total = 0;
	for (const o of objectives) {
		milestoneBase.push(total);
		total += o.kind === 'character' ? o.target - o.current : 1;
	}

	const enter = (s: State, i: number): State => {
		const o = objectives[i];
		if (!o) return { ...s, i, k: 0 };
		return o.kind === 'character'
			? { ...s, i, k: 0, trio: Array(unmaxedTrio).fill(0) }
			: { ...s, i, k: 0, fp: o.fatePoint ? 1 : 0 };
	};

	const fiveStars = (s: State): Move[] => {
		const o = objectives[s.i];
		const b = o.kind === 'character' ? 0 : 1;
		const banner = BANNERS[b];
		const base: State = {
			...s,
			pity: b === 0 ? [0, s.pity[1]] : [s.pity[0], 0],
			k4:
				b === 0
					? [Math.min(s.k4[0] + 1, FOUR_STAR[banner].hard), s.k4[1]]
					: [s.k4[0], Math.min(s.k4[1] + 1, FOUR_STAR[banner].hard)]
		};
		const moves: Move[] = [];
		if (o.kind === 'character') {
			for (const x of characterOutcomes({ guaranteed: s.g, counter: s.c }, r)) {
				const after = { ...base, g: x.next.guaranteed, c: x.next.counter };
				if (x.featured) {
					const k = s.k + 1;
					const refund = targetCopyRefund(o.current + k);
					const done = k === o.target - o.current;
					moves.push({
						refund,
						next: done ? enter(after, s.i + 1) : { ...after, k },
						reached: milestoneBase[s.i] + k - 1
					});
					continue;
				}
				// A lost 50/50: any unmaxed standard 5★ (new, C1–C6 or beyond), or a maxed one.
				for (const j of choices(s.std)) {
					const [std, refund] = addCopy(s.std, j, STARGLITTER.char5);
					moves.push({ refund, next: { ...after, std }, reached: null });
				}
				if (maxedStd) moves.push({ refund: STARGLITTER.char5[2], next: after, reached: null });
			}
		} else {
			for (const x of weaponOutcomes({ fp: s.fp, chart: 'A' }, s.wg)) {
				const after: State = { ...base, fp: x.item === 'A' ? 0 : 1, wg: x.item === 'S' };
				moves.push({
					refund: STARGLITTER.weapon5,
					next: x.item === 'A' ? enter(after, s.i + 1) : after,
					reached: x.item === 'A' ? milestoneBase[s.i] : null
				});
			}
		}
		return moves;
	};

	const otherPulls = (s: State): Move[] => {
		const b = objectives[s.i].kind === 'character' ? 0 : 1;
		const banner = BANNERS[b];
		if (rate(banner, s.pity[b] + 1) >= 1) return [];
		const set = <T>(pair: [T, T], v: T): [T, T] => (b === 0 ? [v, pair[1]] : [pair[0], v]);
		const base: State = { ...s, pity: set(s.pity, s.pity[b] + 1) };
		const moves: Move[] = [];
		const r4 = rate4(banner, s.k4[b] + 1);
		if (r4 < 1)
			moves.push({
				refund: 0,
				next: { ...base, k4: set(s.k4, s.k4[b] + 1) },
				reached: null
			});
		const got = { ...base, k4: set(s.k4, 0) };
		// Featured: a trio character on the character banner, a weapon on the weapon banner.
		const featured = { ...got, g4: set(s.g4, false) };
		if (b === 1) moves.push({ refund: STARGLITTER.weapon4, next: featured, reached: null });
		else {
			for (const j of choices(s.trio)) {
				const [trio, refund] = addCopy(s.trio, j, STARGLITTER.char4);
				moves.push({ refund, next: { ...featured, trio }, reached: null });
			}
			if (maxedTrio) moves.push({ refund: STARGLITTER.char4[2], next: featured, reached: null });
		}
		// Off-banner, unless the 4★ is guaranteed featured: a weapon, or a new off-banner character.
		// An owned one pays at least what a 4★ weapon pays, so the weapon stands in for it.
		if (!s.g4[b]) {
			const off = { ...got, g4: set(s.g4, true) };
			moves.push({ refund: STARGLITTER.weapon4, next: off, reached: null });
			if (s.pool > 0) moves.push({ refund: 0, next: { ...off, pool: s.pool - 1 }, reached: null });
		}
		return moves;
	};

	const key = (s: State) =>
		`${s.i},${s.k},${+s.g}${s.c},${s.fp}${+s.wg},${s.pity},${s.k4},${+s.g4[0]}${+s.g4[1]},${s.trio},${s.pool},${s.std}`;

	/** Largest rise of the deficit at a 5★ pull up to milestone m (worst case). */
	const worstMemo = new Map<string, number>();
	const worst = (s: State, m: number): number => {
		const id = `${m}|${key(s)}`;
		const hit = worstMemo.get(id);
		if (hit !== undefined) return hit;
		let top = -Infinity;
		for (const x of fiveStars(s)) {
			const v = x.reached === m ? 5 : Math.max(5, 5 - x.refund + worst(x.next, m));
			top = Math.max(top, v);
		}
		for (const x of otherPulls(s)) top = Math.max(top, 5 - x.refund + worst(x.next, m));
		worstMemo.set(id, top);
		return top;
	};
	/** Smallest largest rise up to milestone m (every pull a 5★). */
	const bestMemo = new Map<string, number>();
	const bestCase = (s: State, m: number): number => {
		const id = `${m}|${key(s)}`;
		const hit = bestMemo.get(id);
		if (hit !== undefined) return hit;
		let v = Infinity;
		for (const x of fiveStars(s))
			v = Math.min(v, x.reached === m ? 5 : Math.max(5, 5 - x.refund + bestCase(x.next, m)));
		bestMemo.set(id, v);
		return v;
	};

	const { start } = spec;
	const s0: State = enter(
		{
			i: 0,
			k: 0,
			g: start.guaranteed,
			c: start.counter,
			fp: 0,
			wg: start.weaponGuaranteed,
			pity: [start.charPity, start.weaponPity],
			k4: [0, 0],
			g4: [false, false],
			trio: [],
			pool: POOLS.offBanner4 - maxedCount(POOLS.offBanner4, t),
			std: Array(POOLS.standard5 - maxedCount(POOLS.standard5, t)).fill(0)
		},
		0
	);
	// The 4★ process starts anywhere in its stationary state: any pity below hard, either guarantee,
	// on each banner the plan pulls on.
	const starts4 = (b: Banner, used: boolean) =>
		used
			? Array.from({ length: FOUR_STAR[b].hard }, (_, k) =>
					[false, true].map((g) => ({ k, g }))
				).flat()
			: [{ k: 0, g: false }];
	const starts: State[] = [];
	for (const a of starts4(
		'character',
		objectives.some((o) => o.kind === 'character')
	))
		for (const w of starts4(
			'weapon',
			objectives.some((o) => o.kind === 'weapon')
		))
			starts.push({ ...s0, k4: [a.k, w.k], g4: [a.g, w.g] });
	return Array.from({ length: total }, (_, m) => ({
		rMin: bestCase(s0, m),
		rMax: Math.max(...starts.map((s) => worst(s, m)))
	}));
}
