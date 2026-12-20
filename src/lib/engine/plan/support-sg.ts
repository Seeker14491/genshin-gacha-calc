// Support analysis in Starglitter mode (PLAN.md §2.7), over the whole plan in whole Starglitter.
// A milestone needs budget W ≥ R, where R is the largest "cost so far minus refunds received" over
// the 5★ pulls up to it (refunds arrive after their pull, so a 5★ never pays for itself).
//
// The 5★ pools a loss or miss draws on (the standard 5★s, a Chronicled Wish's other characters) may
// hold the plan's other character targets: a standard 5★ can be featured on an Event banner
// (Keqing) or a Chronicled Wish (Jean on Ode to the Dawn Breeze), and a Chronicled Wish holds past
// Event characters. The plan does not say which, so both bounds hold for any such membership. The
// slider's share covers a pool's non-target members. The curves keep the targets out of the pools.
//
// - Impossible below `rMin`: every pull a 5★ with the best outcomes and refunds. A pull that is not a
//   5★ costs 5 and refunds at most 5, so it never lowers R. Lost 50/50s and Chronicled misses all
//   land on one character, which may be in both pools and may be another objective's target (on a
//   Chronicled card with several, any one of them). A pool with no target in it has the most maxed
//   members, the slider's share of all of them.
// - Guaranteed from `rMax`, a conservative bound: every 5★ interval at its longest, every outcome
//   path with the cheapest refunds, and the fewest, cheapest 4★s the hard pity and the pigeonhole
//   limits allow. A loss or miss gives a new unmaxed character first: each other character target
//   is one, unowned, in place of a non-target member, so the slider's share covers the rest, and
//   the wish's other characters are fresh for each Chronicled objective. On each banner there are
//   at least ⌊(initial 4★ pity + pulls − 5★ pulls) / hard pity⌋ 4★s, with initial pity capped
//   one below hard and at most every other drop off-banner on the Event
//   banners (the 4★ guarantee); on the Chronicled Wish any of them can be a new character of the
//   wish's list, then 2 each. Each checkpoint takes its own cheapest 4★s, featured trios and
//   Chronicled lists are pooled across objectives and kept apart from the other pools, and the 4★
//   stabilization rule is ignored. Each relaxation can only raise rMax.
import { characterOutcomes, radianceRates, type CharState } from '../model/character';
import {
	chronicledMove,
	chronicledOutcomes,
	copyRefund as chronicledCopyRefund,
	curvesReached,
	offsetsOf
} from '../model/chronicled';
import { COPIES_TO_C6, FEATURED_4, FOUR_STAR, STARGLITTER, type PityBanner } from '../model/params';
import { firstIntervalMax } from '../model/pity';
import { copyTier, maxedCount } from '../model/starglitter';
import {
	minEDecision,
	orderReached,
	weaponOutcomes,
	weaponStep,
	type WeaponState
} from '../model/weapon';
import { weaponStartState, type Carry } from './kernels';
import {
	chronicledSpec,
	curveCount,
	milestoneCount,
	type NormalizedPlan,
	type NormChronicledObjective,
	type NormObjective,
	type NormWeaponObjective
} from './normalize';

export interface SgSupport {
	/** Smallest requirement of any path (Starglitter). */
	rMin: number;
	/** Requirement no path exceeds under the worst-case refunds (Starglitter). */
	rMax: number;
}

/**
 * Progress inside the current objective. `c` (best case only): copies of the target that losses and
 * misses before the objective may have given, which its own copies then pay on top of; on a
 * Chronicled card, of its target `at`. A Chronicled card's targets are at `level` (constellation or
 * refinement), which can pass the target when a finished one comes again.
 */
type Inner =
	| { kind: 'character'; k: number; s: CharState; c: number }
	| { kind: 'weapon'; s: WeaponState }
	| { kind: 'chronicled'; level: number[]; fp: 0 | 1; toward: number; c: number; at: number };

interface PathState {
	i: number;
	inner: Inner;
	/** Character state carried to the next character objective. */
	char: CharState;
	charPity: number;
	weaponPity: number;
	weaponGuaranteed: boolean;
	chronPity: number;
	/** Lost 50/50s so far in the plan. */
	losses: number;
	/** Misses so far on the current Chronicled objective's character path, whose pool is fresh. */
	misses: number;
	/** Lost 50/50s and Chronicled misses on a character path so far in the plan. */
	pulled: number;
	/** Best case: those of them drawn from a pool with no maxed member. */
	low: number;
}

interface Step {
	p: number;
	/** Milestones reached by this 5★. */
	reached: number[];
	/** This 5★'s refund; losses and Chronicled misses on a character path are priced by the walk. */
	refund: number | 'loss' | 'miss';
	inner: Inner;
	/** The objective is complete. */
	done: boolean;
	char?: CharState;
}

/**
 * The inner state up to what its continuations depend on. A Chronicled card's finished targets are
 * alike to min-E and reach no curves, so only their levels as a multiset matter, through what their
 * next copies pay: the level, plus `c` for target `at`, with C6 and beyond alike (the next pays 25),
 * and nothing on a weapon path, where every 5★ pays the same. The targets still needed keep their
 * places.
 */
const innerKey = (x: Inner, o: NormObjective) => {
	if (x.kind === 'character') return `c${x.k}.${+x.s.guaranteed}.${x.s.counter}.${x.c}`;
	if (x.kind === 'weapon') return `w${x.s.a}.${x.s.b}.${x.s.fp}${x.s.chart}.${+x.s.g}`;
	if (o.kind !== 'chronicled') throw new Error('Objective and progress disagree');
	const needed: string[] = [];
	const finished: number[] = [];
	o.targets.forEach((t, j) => {
		const lv = x.level[j];
		if (lv < t.target) needed.push(`${j}:${lv}`);
		else if (o.path === 'character') finished.push(Math.min(lv + (j === x.at ? x.c : 0), 6));
	});
	const at = x.at >= 0 && x.level[x.at] < o.targets[x.at].target ? `${x.c}@${x.at}` : '';
	return `r${needed}/${finished.sort((a, b) => a - b)}.${x.fp}${x.toward}.${at}`;
};

/** The state without the loss counts, which the walks compare instead (refunds per loss only grow). */
const stateKey = (st: PathState, objectives: readonly NormObjective[]) =>
	`${st.i}|${innerKey(st.inner, objectives[st.i])}|${+st.char.guaranteed}${st.char.counter}|${st.charPity},${st.weaponPity},${+st.weaponGuaranteed},${st.chronPity}`;

/** Curves (`curveCount`) reached when a weapon objective's state goes from `before` to `after`. */
function weaponMilestones(
	o: NormWeaponObjective,
	before: WeaponState,
	after: WeaponState
): number[] {
	const out: number[] = [];
	if (after.a < before.a) out.push(o.a - after.a - 1);
	if (after.b < before.b) out.push(o.a + (o.b - after.b) - 1);
	if (o.b > 0) {
		if (after.a === 0 && after.b === 0) out.push(o.a + o.b);
		const order = orderReached(before, after);
		if (order >= 0) out.push(milestoneCount(o) + order);
	}
	return out;
}

/**
 * Each objective's curves' support (`curveCount`). `stats`, for tests, receives the distinct states
 * the two walks explored.
 */
export function starglitterSupport(
	{ objectives, counter2Win, pools, start }: NormalizedPlan,
	starts: Carry[],
	t: number,
	stats?: { states: number }
): SgSupport[][] {
	const r2 = radianceRates(counter2Win);
	const out: SgSupport[][] = objectives.map((o) =>
		Array.from({ length: curveCount(o) }, () => ({ rMin: Infinity, rMax: -Infinity }))
	);
	if (!objectives.length) return out;

	/**
	 * The objective's start. On a Chronicled card the copies `c` may be any one target's, one start
	 * each.
	 */
	const startInners = (o: NormObjective, st: Omit<PathState, 'inner' | 'i'>): Inner[] => {
		const c = Math.min(st.low, COPIES_TO_C6);
		if (o.kind === 'character') return [{ kind: 'character', k: 0, s: st.char, c }];
		if (o.kind === 'weapon')
			return [{ kind: 'weapon', s: weaponStartState(o, st.weaponGuaranteed) }];
		const level = o.targets.map((x) => x.current);
		const at = c > 0 && o.path === 'character' ? o.targets.map((_, j) => j) : [-1];
		return at.map((j) => ({
			kind: 'chronicled',
			level,
			fp: o.fp,
			toward: o.toward,
			c: j < 0 ? 0 : c,
			at: j
		}));
	};
	/** A copy of the target bringing it to `level` (C0 = 0), on top of `c` copies from losses. */
	const copyRefund = (level: number, c: number) => STARGLITTER.char5[copyTier(level + c)];

	/** Outcomes of the objective's next 5★. */
	const stepCache = new Map<string, Step[]>();
	const stepsOf = (i: number, inner: Inner): Step[] => {
		const key = `${i}|${innerKey(inner, objectives[i])}`;
		let steps = stepCache.get(key);
		if (!steps) stepCache.set(key, (steps = outcomesOf(objectives[i], inner)));
		return steps;
	};
	const outcomesOf = (o: NormObjective, inner: Inner): Step[] => {
		if (inner.kind === 'character' && o.kind === 'character') {
			return characterOutcomes(inner.s, r2).map((x) => {
				const k = x.featured ? inner.k + 1 : inner.k;
				return {
					p: x.p,
					reached: x.featured ? [k - 1] : [],
					refund: x.featured ? copyRefund(o.current + k, inner.c) : 'loss',
					inner: { kind: 'character', k, s: x.next, c: inner.c },
					done: k === o.copies,
					char: x.next
				};
			});
		}
		if (inner.kind === 'weapon' && o.kind === 'weapon') {
			const dec = minEDecision(inner.s);
			return weaponOutcomes(dec, inner.s.g).map((x) => {
				const s = weaponStep(inner.s, dec, x.item);
				return {
					p: x.p,
					reached: weaponMilestones(o, inner.s, s),
					refund: STARGLITTER.weapon5,
					inner: { kind: 'weapon', s },
					done: s.a === 0 && s.b === 0
				};
			});
		}
		if (inner.kind === 'chronicled' && o.kind === 'chronicled') {
			const spec = chronicledSpec(o);
			const target = o.targets.map((x) => x.target);
			const r = inner.level.map((lv, j) => Math.max(0, target[j] - lv));
			const m = chronicledMove(spec.items, r, inner.fp, inner.toward);
			return chronicledOutcomes(spec.items, r.length, m).map((x) => {
				const level = inner.level.slice();
				if (x.item >= 0) level[x.item]++;
				const t = level.map((lv, j) => Math.max(0, target[j] - lv));
				const c = (j: number) => (j === inner.at ? inner.c : 0);
				return {
					p: x.p,
					reached: curvesReached(spec.needs, offsetsOf(spec.needs), r, t, x.item),
					refund:
						o.path === 'weapon'
							? STARGLITTER.weapon5
							: x.item >= 0
								? chronicledCopyRefund(level[x.item] + c(x.item))
								: 'miss',
					inner: {
						kind: 'chronicled',
						level,
						...(x.item === m.designated
							? { fp: 0 as const, toward: 0 }
							: { fp: 1 as const, toward: m.designated }),
						c: inner.c,
						at: inner.at
					},
					done: t.every((v) => v === 0)
				};
			});
		}
		throw new Error('Objective and progress disagree');
	};

	/** The longest wait for the objective's next 5★. */
	const longest = (o: NormObjective, st: PathState): number =>
		firstIntervalMax(
			o.kind,
			o.kind === 'character' ? st.charPity : o.kind === 'weapon' ? st.weaponPity : st.chronPity
		);

	/** The states after a 5★: one, or one per start of the objective it leads into. */
	const advance = (st: PathState, o: NormObjective, x: Step, best: boolean): PathState[] => {
		const lost = x.refund === 'loss' || x.refund === 'miss';
		const next: PathState = {
			...st,
			inner: x.inner,
			char: x.char ?? st.char,
			charPity: o.kind === 'character' ? 0 : st.charPity,
			weaponPity: o.kind === 'weapon' ? 0 : st.weaponPity,
			weaponGuaranteed: o.kind === 'weapon' ? false : st.weaponGuaranteed,
			chronPity: o.kind === 'chronicled' ? 0 : st.chronPity,
			losses: st.losses + (x.refund === 'loss' ? 1 : 0),
			misses: st.misses + (x.refund === 'miss' ? 1 : 0),
			pulled: st.pulled + (lost ? 1 : 0),
			low: st.low + (best && lost && poolMaxed(o) === 0 ? 1 : 0)
		};
		if (!x.done) return [next];
		next.i = st.i + 1;
		next.misses = 0;
		if (next.i === objectives.length) return [next];
		return startInners(objectives[next.i], next).map((inner) => ({ ...next, inner }));
	};

	const maxedStd = maxedCount(pools.standard5, t);
	/**
	 * A Chronicled Wish's 5★ characters the card doesn't want: how many there are, and how many start
	 * maxed.
	 */
	const others = (o: NormChronicledObjective) => {
		const size = o.pool.characters5 - o.targets.length;
		return { size, maxed: maxedCount(size, t) };
	};
	/** Maxed members of the pool a loss or miss in objective o draws on, with no target in it. */
	const poolMaxed = (o: NormObjective) => (o.kind === 'chronicled' ? others(o).maxed : maxedStd);

	// -- Best case: d = 5·(5★ pulls) − refunds received ---------------------------------------------
	/**
	 * Copies of the target character of objective j while objective i runs: its target level once
	 * done, its starting level before (C0 is one copy).
	 */
	const targetCopies = (j: number, i: number): number => {
		const o = objectives[j];
		if (o.kind === 'weapon' || (o.kind === 'chronicled' && o.path === 'weapon')) return 0;
		if (o.kind === 'chronicled')
			return Math.max(...o.targets.map((x) => (j < i ? x.target : x.current) + 1));
		return (j < i ? o.current + o.copies : o.current) + 1;
	};
	/**
	 * Most copies a loss or miss in objective i may find on another objective's target, which may be
	 * in either pool. The pools are otherwise fresh, so this is all the walk adds.
	 */
	const ownedTarget = objectives.map((_, i) => {
		let most = 0;
		objectives.forEach((_, j) => {
			if (j !== i) most = Math.max(most, targetCopies(j, i));
		});
		return most;
	});
	/**
	 * Every loss and miss on one character, which may be in both pools and may be another
	 * objective's target: the best refund of every one at once. A maxed character pays 25 when the
	 * pool drawn from has one. Otherwise the character may also be a later objective's target, whose
	 * own copies then pay on top of them (`low` feeds `Inner.c`); a maxed one paying 25 at once is
	 * never worse than that.
	 */
	const bestLoss = (o: NormObjective, i: number, pulled: number) =>
		poolMaxed(o) > 0 ? STARGLITTER.char5[2] : STARGLITTER.char5[copyTier(pulled + ownedTarget[i])];
	// A path is pruned when an explored one at the same state had d and R at most its own and at
	// least as many losses of each count (each later loss and copy then refunds at least as much):
	// every continuation then needs at least as much from it.
	const seenMin = new Map<string, [d: number, R: number, losses: number, low: number][]>();
	const walkMin = (st: PathState, d: number, R: number): void => {
		if (st.i === objectives.length) return;
		const key = stateKey(st, objectives);
		const losses = Math.min(st.pulled, COPIES_TO_C6);
		const low = Math.min(st.low, COPIES_TO_C6);
		let seen = seenMin.get(key);
		if (!seen) seenMin.set(key, (seen = []));
		for (const [d0, R0, l0, w0] of seen)
			if (d0 <= d && R0 <= R && l0 >= losses && w0 >= low) return;
		seen.push([d, R, losses, low]);
		const o = objectives[st.i];
		const R2 = Math.max(R, d + 5);
		for (const x of stepsOf(st.i, st.inner).slice().reverse()) {
			const refund = typeof x.refund === 'number' ? x.refund : bestLoss(o, st.i, st.pulled);
			for (const m of x.reached) out[st.i][m].rMin = Math.min(out[st.i][m].rMin, R2);
			for (const next of advance(st, o, x, true)) walkMin(next, d + 5 - refund, R2);
		}
	};

	// -- Worst case ---------------------------------------------------------------------------------
	const sliderFresh = FEATURED_4 - maxedCount(FEATURED_4, t);
	// Prefix totals let all featured drops use the cheapest copies on any phase so far.
	// Explicit starts have a finite number of copies left at the C1–C6 rate. For a
	// slider-only trio keep the original conservative allowance for duplicates.
	const triosSoFar: { fresh: number; duplicates: number; upcoming: number }[] = [];
	let fresh = 0;
	let duplicates = 0;
	let firstWeapon: { index: number; linked: boolean } | undefined;
	for (const [i, o] of objectives.entries()) {
		if (o.kind === 'weapon' && (!firstWeapon || o.trioGroup !== undefined))
			firstWeapon = { index: i, linked: o.trioGroup !== undefined };
		if (o.kind === 'character' && !o.samePhase) {
			const unowned = o.featured4?.filter((c) => c < 0).length ?? sliderFresh;
			fresh += unowned;
			if (o.featured4) {
				for (const c of o.featured4) duplicates += 6 - Math.max(0, c);
			} else if (unowned) duplicates = Infinity;
			// Before the character card, only off-banner weapon pulls can give this
			// trio. Allow for an overlap with entered levels even in older inputs
			// that don't say which phase the weapon is on.
			if (firstWeapon && (firstWeapon.linked || o.featured4)) {
				for (let j = firstWeapon.index; j < i; j++) triosSoFar[j].upcoming = unowned;
			}
		}
		if (o.kind === 'character') firstWeapon = undefined;
		triosSoFar.push({ fresh, duplicates, upcoming: 0 });
	}
	const maxOff = (k: number, b: 'character' | 'weapon') =>
		start[b].fourStar?.guaranteed ? Math.floor(k / 2) : Math.ceil(k / 2);
	const MAX_4STAR_REFUND = Math.max(...STARGLITTER.char4, STARGLITTER.weapon4);
	/** New unmaxed characters first, then duplicates (10), and 25 only when all are maxed. */
	const worstOf = (before: number, size: number, maxed: number) =>
		before < size - maxed
			? STARGLITTER.char5[0]
			: maxed < size
				? STARGLITTER.char5[1]
				: STARGLITTER.char5[2];
	/** Character targets of an objective: its own, which its losses or misses never give. */
	const ownTargets = (o: NormObjective) =>
		o.kind === 'character'
			? 1
			: o.kind === 'chronicled' && o.path === 'character'
				? o.targets.length
				: 0;
	const targets = objectives.reduce((a, o) => a + ownTargets(o), 0);
	/**
	 * Maxed members of a 5★ pool of `size` that holds every character target but objective o's own,
	 * unowned.
	 */
	const worstMaxed = (size: number, o: NormObjective) =>
		maxedCount(Math.max(0, size - (targets - ownTargets(o))), t);
	/**
	 * A lost 50/50 from the standard 5★s, or a miss from the wish's characters the card doesn't want,
	 * fresh for each Chronicled objective. Past the new ones a member pays 10 here, and 25 only when
	 * all are maxed: a member pulled past C6 would pay 25, so this is never more.
	 */
	const worstLoss = (o: NormObjective, st: PathState) => {
		if (o.kind !== 'chronicled')
			return worstOf(st.losses, pools.standard5, worstMaxed(pools.standard5, o));
		const { size } = others(o);
		return worstOf(st.misses, size, worstMaxed(size, o));
	};
	/** New 4★ characters on a Chronicled objective's list. */
	const newChronicled4 = (o: NormObjective | undefined) =>
		o?.kind === 'chronicled' ? o.pool.characters4 - maxedCount(o.pool.characters4, t) : 0;
	const refundCache = new Map<number, number>();
	/** Cheapest refund of kc character-banner and kw weapon-banner 4★s through objective i. */
	const minRefund4 = (kc: number, kw: number, i: number): number => {
		const key = (kc * 4096 + kw) * objectives.length + i;
		let best = refundCache.get(key);
		if (best !== undefined) return best;
		const { fresh: newTrio, duplicates, upcoming } = triosSoFar[i];
		// Both banners may use every unowned off-banner character and every trio
		// so far, including the initial slider trio. Reserve at most uw first
		// copies from an upcoming trio for the weapon banner alone.
		const uw = maxOff(kw, 'weapon');
		const newPool =
			pools.offBanner4 -
			maxedCount(pools.offBanner4, t) +
			sliderFresh +
			newTrio +
			Math.min(uw, upcoming);
		best = Infinity;
		for (let uc = 0; uc <= maxOff(kc, 'character'); uc++) {
			const paid = Math.max(0, kc - uc - newTrio);
			const low = Math.min(paid, duplicates);
			const featured = low * STARGLITTER.char4[1] + (paid - low) * STARGLITTER.char4[2];
			const off = Math.max(0, uc + uw - newPool) * STARGLITTER.weapon4;
			best = Math.min(best, featured + off + (kw - uw) * STARGLITTER.weapon4);
		}
		refundCache.set(key, best);
		return best;
	};
	/**
	 * Cheapest refund of k Chronicled 4★s with `fresh` new characters on the lists so far: those pay
	 * 0, any other 4★ pays at least what a 4★ weapon pays.
	 */
	const minChronicled4 = (k: number, fresh: number) => Math.max(0, k - fresh) * STARGLITTER.weapon4;
	const fourStarFloor = (banner: PityBanner, pulls: number, fives: number) => {
		const hard = FOUR_STAR[banner].hard;
		const pity = Math.min(hard - 1, start[banner].fourStar?.pity ?? 0);
		return Math.max(0, Math.floor((pity + pulls - fives) / hard));
	};

	interface Tally {
		/** Pulls on each banner so far, and the 5★ pulls among them. */
		pc: number;
		nc: number;
		pw: number;
		nw: number;
		pr: number;
		nr: number;
		/** New 4★ characters on the Chronicled lists so far. */
		fresh: number;
		/** 5★ refunds received. */
		G: number;
	}
	interface Visit {
		w: Tally;
		R: number;
		/** Losses so far, capped where the refund per loss stops changing. */
		losses: number;
		/** Misses on the current Chronicled objective, likewise. */
		misses: number;
	}
	/**
	 * Whether every continuation of tally a (requirement Ra) needs at least what it needs from b at
	 * the same state. Checkpoints ahead need 5 per pull so far, minus the cheapest refund of the 4★s
	 * those pulls must hold, minus G. Extra pulls add 5 each and extra forced 4★s at most 5 each (at
	 * most one per hard pity of extra non-5★ pulls), so a's checkpoints are never lower when its
	 * extra pulls outweigh those 4★s and its extra 5★ refunds.
	 */
	const covers = (
		{ w: a, R: Ra, losses: la, misses: ma }: Visit,
		{ w: b, R: Rb, losses: lb, misses: mb }: Visit
	) => {
		// Fewer losses so far: each later loss refunds no more.
		if (Ra < Rb || a.fresh !== b.fresh || la > lb || ma > mb) return false;
		const extra4 = (dp: number, dn: number, banner: PityBanner) =>
			Math.max(0, Math.ceil((dp - dn) / FOUR_STAR[banner].hard));
		const margin =
			STARGLITTER.perFate * (a.pc - b.pc + a.pw - b.pw + a.pr - b.pr) -
			MAX_4STAR_REFUND *
				(extra4(a.pc - b.pc, a.nc - b.nc, 'character') +
					extra4(a.pw - b.pw, a.nw - b.nw, 'weapon') +
					extra4(a.pr - b.pr, a.nr - b.nr, 'chronicled')) -
			(a.G - b.G);
		return margin >= 0;
	};
	// Worse outcomes first, so the paths that cover others are usually explored before them.
	const seenMax = new Map<string, Visit[]>();
	const walkMax = (st: PathState, w: Tally, R: number): void => {
		if (st.i === objectives.length) return;
		const key = stateKey(st, objectives);
		let seen = seenMax.get(key);
		if (!seen) seenMax.set(key, (seen = []));
		const visit = {
			w,
			R,
			losses: Math.min(st.losses, pools.standard5),
			misses: Math.min(st.misses, COPIES_TO_C6)
		};
		if (seen.some((x) => covers(x, visit))) return;
		seen.push(visit);
		const o = objectives[st.i];
		const on = (b: PityBanner) => (o.kind === b ? 1 : 0);
		const wait = longest(o, st);
		const pc = w.pc + on('character') * wait;
		const pw = w.pw + on('weapon') * wait;
		const pr = w.pr + on('chronicled') * wait;
		// 4★s come from the pulls before this 5★.
		const kc = fourStarFloor('character', pc - on('character'), w.nc);
		const kw = fourStarFloor('weapon', pw - on('weapon'), w.nw);
		const kr = fourStarFloor('chronicled', pr - on('chronicled'), w.nr);
		const R2 = Math.max(
			R,
			5 * (pc + pw + pr) - minRefund4(kc, kw, st.i) - minChronicled4(kr, w.fresh) - w.G
		);
		for (const x of stepsOf(st.i, st.inner).slice().reverse()) {
			const refund = typeof x.refund === 'number' ? x.refund : worstLoss(o, st);
			for (const m of x.reached) out[st.i][m].rMax = Math.max(out[st.i][m].rMax, R2);
			for (const next of advance(st, o, x, false)) {
				const entered = next.i !== st.i ? objectives[next.i] : undefined;
				walkMax(
					next,
					{
						pc,
						pw,
						pr,
						nc: w.nc + on('character'),
						nw: w.nw + on('weapon'),
						nr: w.nr + on('chronicled'),
						fresh: w.fresh + newChronicled4(entered),
						G: w.G + refund
					},
					R2
				);
			}
		}
	};

	for (const carry of starts) {
		const base = {
			char: { guaranteed: carry.char.guaranteed, counter: carry.char.counter },
			charPity: carry.char.pity,
			weaponPity: carry.weapon.pity,
			weaponGuaranteed: carry.weapon.guaranteed,
			chronPity: carry.chron.pity,
			losses: 0,
			misses: 0,
			pulled: 0,
			low: 0
		};
		const fresh = newChronicled4(objectives[0]);
		for (const inner of startInners(objectives[0], base)) {
			const st: PathState = { ...base, i: 0, inner };
			walkMin(st, 0, 0);
			walkMax(st, { pc: 0, nc: 0, pw: 0, nw: 0, pr: 0, nr: 0, fresh, G: 0 }, 0);
		}
	}
	if (stats) stats.states = seenMin.size + seenMax.size;
	return out;
}

/** Fates needed for a requirement of R Starglitter with `leftover` Starglitter in hand. */
export const fatesFor = (R: number, leftover: number) =>
	Math.max(0, Math.ceil((R - leftover) / STARGLITTER.perFate));
