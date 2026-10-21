// Support analysis in Starglitter mode (PLAN.md §2.7), over the whole plan in whole Starglitter.
// A milestone needs budget W ≥ R, where R is the largest "cost so far minus refunds received" over
// the 5★ pulls up to it (refunds arrive after their pull, so a 5★ never pays for itself).
//
// - Impossible below `rMin`: every pull a 5★ with the best outcomes and refunds. A pull that is not a
//   5★ costs 5 and refunds at most 5, so it never lowers R. Where the strategy forces such pulls
//   (the pulls before a switch pity), they are counted at a full 5 refund, which is not always
//   reachable, so only then can the threshold err, toward "possible".
// - Guaranteed from `rMax`, a conservative bound: every 5★ interval at its longest, every outcome
//   path with the cheapest refunds (new unmaxed standard characters first), and the fewest, cheapest
//   4★s the hard pity and the pigeonhole limits allow. On each banner there are at least
//   ⌊(pulls − 5★ pulls) / hard pity⌋ 4★s, at most every other one off-banner (the 4★ guarantee).
//   Each checkpoint takes its own cheapest 4★s, featured trios are pooled across objectives, and the
//   4★ stabilization rule is ignored. Each relaxation can only raise rMax.
import { characterOutcomes, radianceRates, type CharState } from '../model/character';
import { COPIES_TO_C6, FOUR_STAR, POOLS, STARGLITTER, type Banner } from '../model/params';
import { firstIntervalMax } from '../model/pity';
import { copyTier, maxedCount, targetCopyRefund } from '../model/starglitter';
import {
	minEDecision,
	weaponOutcomes,
	weaponStep,
	type Decision,
	type WeaponState
} from '../model/weapon';
import { switchSplit, weaponStartState, type Carry, type ResolvedObjective } from './kernels';
import { milestoneCount } from './normalize';

export interface SgSupport {
	/** Smallest requirement of any path (Starglitter). */
	rMin: number;
	/** Requirement no path exceeds under the worst-case refunds (Starglitter). */
	rMax: number;
}

/** Progress inside the current objective. */
type Inner =
	| { kind: 'character'; k: number; s: CharState }
	| { kind: 'weapon'; s: WeaponState; first: boolean };

interface PathState {
	i: number;
	inner: Inner;
	/** Character state carried to the next character objective. */
	char: CharState;
	charPity: number;
	weaponPity: number;
	weaponGuaranteed: boolean;
	/** Lost 50/50s so far in the plan. */
	losses: number;
}

interface Step {
	p: number;
	/** Milestones reached by this 5★. */
	reached: number[];
	/** This 5★'s refund; losses are priced by the walk. */
	refund: number | 'loss';
	inner: Inner;
	/** The objective is complete. */
	done: boolean;
	char?: CharState;
}

/** A first-interval segment: the decision in force and its longest interval. */
interface Segment {
	d?: Decision;
	xMax: number;
}

const innerKey = (x: Inner) =>
	x.kind === 'character'
		? `c${x.k}.${+x.s.guaranteed}.${x.s.counter}`
		: `w${x.s.a}.${x.s.b}.${x.s.fp}${x.s.chart}.${+x.s.g}.${+x.first}`;

/** The state without the loss count, which the walks compare instead (refunds per loss only grow). */
const stateKey = (st: PathState) =>
	`${st.i}|${innerKey(st.inner)}|${+st.char.guaranteed}${st.char.counter}|${st.charPity},${st.weaponPity},${+st.weaponGuaranteed}`;

/** Milestone indices reached when a weapon objective's state goes from `before` to `after`. */
function weaponMilestones(
	o: ResolvedObjective & { kind: 'weapon' },
	before: WeaponState,
	after: WeaponState
): number[] {
	const out: number[] = [];
	if (after.a < before.a) out.push(o.a - after.a - 1);
	if (after.b < before.b) out.push(o.a + (o.b - after.b) - 1);
	if (o.b > 0 && after.a === 0 && after.b === 0) out.push(o.a + o.b);
	return out;
}

export function starglitterSupport(
	objectives: ResolvedObjective[],
	starts: Carry[],
	counter2Win: number,
	t: number
): SgSupport[][] {
	const r2 = radianceRates(counter2Win);
	const out: SgSupport[][] = objectives.map((o) =>
		Array.from({ length: milestoneCount(o) }, () => ({ rMin: Infinity, rMax: -Infinity }))
	);
	if (!objectives.length) return out;

	const startInner = (o: ResolvedObjective, st: Omit<PathState, 'inner' | 'i'>): Inner =>
		o.kind === 'character'
			? { kind: 'character', k: 0, s: st.char }
			: { kind: 'weapon', s: weaponStartState(o, st.weaponGuaranteed), first: true };

	/** Outcomes of the objective's next 5★ under decision `d` (the first weapon 5★ only). */
	const stepCache = new Map<string, Step[]>();
	const stepsOf = (i: number, inner: Inner, d?: Decision): Step[] => {
		const key = `${i}|${innerKey(inner)}|${d ? d.chart + d.fp : ''}`;
		let steps = stepCache.get(key);
		if (!steps) stepCache.set(key, (steps = outcomesOf(objectives[i], inner, d)));
		return steps;
	};
	const outcomesOf = (o: ResolvedObjective, inner: Inner, d?: Decision): Step[] => {
		if (inner.kind === 'character' && o.kind === 'character') {
			return characterOutcomes(inner.s, r2).map((x) => {
				const k = x.featured ? inner.k + 1 : inner.k;
				return {
					p: x.p,
					reached: x.featured ? [k - 1] : [],
					refund: x.featured ? targetCopyRefund(o.current + k) : 'loss',
					inner: { kind: 'character', k, s: x.next },
					done: k === o.copies,
					char: x.next
				};
			});
		}
		if (inner.kind === 'weapon' && o.kind === 'weapon') {
			const dec = d ?? minEDecision(inner.s);
			return weaponOutcomes(dec, inner.s.g).map((x) => {
				const s = weaponStep(inner.s, dec, x.item);
				return {
					p: x.p,
					reached: weaponMilestones(o, inner.s, s),
					refund: STARGLITTER.weapon5,
					inner: { kind: 'weapon', s, first: false },
					done: s.a === 0 && s.b === 0
				};
			});
		}
		throw new Error('Objective and progress disagree');
	};

	/** The next 5★'s interval segments. */
	const segments = (o: ResolvedObjective, st: PathState): Segment[] => {
		if (o.kind === 'character') {
			return [{ xMax: firstIntervalMax('character', st.charPity) }];
		}
		const M = firstIntervalMax('weapon', st.weaponPity);
		if (st.inner.kind !== 'weapon' || !st.inner.first) return [{ xMax: M }];
		const j = switchSplit(o.strategy, st.weaponPity, M);
		const out: Segment[] = [];
		if (j > 0) out.push({ d: o.strategy.hold, xMax: j });
		if (j < M) out.push({ d: o.strategy.to!, xMax: M });
		return out;
	};

	const advance = (st: PathState, o: ResolvedObjective, x: Step): PathState => {
		const onChar = o.kind === 'character';
		const next: PathState = {
			...st,
			inner: x.inner,
			char: x.char ?? st.char,
			charPity: onChar ? 0 : st.charPity,
			weaponPity: onChar ? st.weaponPity : 0,
			weaponGuaranteed: onChar ? st.weaponGuaranteed : false,
			losses: st.losses + (x.refund === 'loss' ? 1 : 0)
		};
		if (!x.done) return next;
		next.i = st.i + 1;
		if (next.i < objectives.length) next.inner = startInner(objectives[next.i], next);
		return next;
	};

	const M8 = maxedCount(POOLS.standard5, t);

	// -- Best case: d = 5·(5★ pulls) − refunds received ---------------------------------------------
	/** All losses on one character: the best refund of every loss at once. */
	const bestLoss = (before: number) =>
		M8 > 0 ? STARGLITTER.char5[2] : STARGLITTER.char5[copyTier(before)];
	// A path is pruned when an explored one at the same state had d and R at most its own and at
	// least as many losses (each later loss then refunds at least as much): every continuation then
	// needs at least as much from it.
	const seenMin = new Map<string, [d: number, R: number, losses: number][]>();
	const walkMin = (st: PathState, d: number, R: number): void => {
		if (st.i === objectives.length) return;
		const key = stateKey(st);
		const losses = Math.min(st.losses, COPIES_TO_C6);
		let seen = seenMin.get(key);
		if (!seen) seenMin.set(key, (seen = []));
		for (const [d0, R0, l0] of seen) if (d0 <= d && R0 <= R && l0 >= losses) return;
		seen.push([d, R, losses]);
		const o = objectives[st.i];
		for (const seg of segments(o, st)) {
			const R2 = Math.max(R, d + 5);
			for (const x of stepsOf(st.i, st.inner, seg.d).slice().reverse()) {
				const refund = x.refund === 'loss' ? bestLoss(st.losses) : x.refund;
				for (const m of x.reached) out[st.i][m].rMin = Math.min(out[st.i][m].rMin, R2);
				walkMin(advance(st, o, x), d + 5 - refund, R2);
			}
		}
	};

	// -- Worst case ---------------------------------------------------------------------------------
	const M3 = maxedCount(POOLS.featured4, t);
	const M45 = maxedCount(POOLS.offBanner4, t);
	const trioDuplicate = M3 < POOLS.featured4 ? STARGLITTER.char4[1] : STARGLITTER.char4[2];
	const MAX_4STAR_REFUND = Math.max(...STARGLITTER.char4, STARGLITTER.weapon4);
	/** New unmaxed characters first, then duplicates (10), and 25 only when all are maxed. */
	const worstLoss = (before: number) =>
		before < POOLS.standard5 - M8
			? STARGLITTER.char5[0]
			: M8 < POOLS.standard5
				? STARGLITTER.char5[1]
				: STARGLITTER.char5[2];
	const refundCache = new Map<number, number>();
	/** Cheapest refund of kc character-banner and kw weapon-banner 4★s with `trios` featured trios. */
	const minRefund4 = (kc: number, kw: number, trios: number): number => {
		const key = (kc * 4096 + kw) * 64 + trios;
		let best = refundCache.get(key);
		if (best !== undefined) return best;
		const newTrio = (POOLS.featured4 - M3) * trios;
		const newPool = POOLS.offBanner4 - M45;
		// Off-banner 4★s: at most every other one, cheapest as new pool characters, else 2.
		const uw = Math.ceil(kw / 2);
		best = Infinity;
		for (let uc = 0; uc <= Math.ceil(kc / 2); uc++) {
			const featured = Math.max(0, kc - uc - newTrio) * trioDuplicate;
			const off = Math.max(0, uc + uw - newPool) * STARGLITTER.weapon4;
			best = Math.min(best, featured + off + (kw - uw) * STARGLITTER.weapon4);
		}
		refundCache.set(key, best);
		return best;
	};
	const fourStarFloor = (banner: Banner, pulls: number, fives: number) =>
		Math.max(0, Math.floor((pulls - fives) / FOUR_STAR[banner].hard));

	interface Tally {
		/** Pulls on each banner so far, and the 5★ pulls among them. */
		pc: number;
		nc: number;
		pw: number;
		nw: number;
		trios: number;
		/** 5★ refunds received. */
		G: number;
	}
	interface Visit {
		w: Tally;
		R: number;
		/** Losses so far, capped where the refund per loss stops changing. */
		losses: number;
	}
	/**
	 * Whether every continuation of tally a (requirement Ra) needs at least what it needs from b at
	 * the same state. Checkpoints ahead need 5 per pull so far, minus the cheapest refund of the 4★s
	 * those pulls must hold, minus G. Extra pulls add 5 each and extra forced 4★s at most 5 each (at
	 * most one per hard pity of extra non-5★ pulls), so a's checkpoints are never lower when its
	 * extra pulls outweigh those 4★s and its extra 5★ refunds.
	 */
	const covers = ({ w: a, R: Ra, losses: la }: Visit, { w: b, R: Rb, losses: lb }: Visit) => {
		// Fewer losses so far: each later loss refunds no more.
		if (Ra < Rb || a.trios !== b.trios || la > lb) return false;
		const extra4 = (dp: number, dn: number, banner: Banner) =>
			Math.max(0, Math.ceil((dp - dn) / FOUR_STAR[banner].hard));
		const margin =
			STARGLITTER.perFate * (a.pc - b.pc + a.pw - b.pw) -
			MAX_4STAR_REFUND *
				(extra4(a.pc - b.pc, a.nc - b.nc, 'character') +
					extra4(a.pw - b.pw, a.nw - b.nw, 'weapon')) -
			(a.G - b.G);
		return margin >= 0;
	};
	// Worse outcomes first, so the paths that cover others are usually explored before them.
	const seenMax = new Map<string, Visit[]>();
	const walkMax = (st: PathState, w: Tally, R: number): void => {
		if (st.i === objectives.length) return;
		const key = stateKey(st);
		let seen = seenMax.get(key);
		if (!seen) seenMax.set(key, (seen = []));
		const visit = { w, R, losses: Math.min(st.losses, POOLS.standard5) };
		if (seen.some((x) => covers(x, visit))) return;
		seen.push(visit);
		const o = objectives[st.i];
		const onChar = o.kind === 'character';
		for (const seg of segments(o, st).reverse()) {
			const pc = w.pc + (onChar ? seg.xMax : 0);
			const pw = w.pw + (onChar ? 0 : seg.xMax);
			// 4★s come from the pulls before this 5★.
			const kc = fourStarFloor('character', onChar ? pc - 1 : pc, w.nc);
			const kw = fourStarFloor('weapon', onChar ? pw : pw - 1, w.nw);
			const R2 = Math.max(R, 5 * (pc + pw) - minRefund4(kc, kw, w.trios) - w.G);
			for (const x of stepsOf(st.i, st.inner, seg.d).slice().reverse()) {
				const refund = x.refund === 'loss' ? worstLoss(st.losses) : x.refund;
				for (const m of x.reached) out[st.i][m].rMax = Math.max(out[st.i][m].rMax, R2);
				const next = advance(st, o, x);
				const newTrio = next.i !== st.i && objectives[next.i]?.kind === 'character';
				walkMax(
					next,
					{
						pc,
						pw,
						nc: w.nc + (onChar ? 1 : 0),
						nw: w.nw + (onChar ? 0 : 1),
						trios: w.trios + (newTrio ? 1 : 0),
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
			losses: 0
		};
		const st: PathState = { ...base, i: 0, inner: startInner(objectives[0], base) };
		walkMin(st, 0, 0);
		const trios = objectives[0].kind === 'character' ? 1 : 0;
		walkMax(st, { pc: 0, nc: 0, pw: 0, nw: 0, trios, G: 0 }, 0);
	}
	return out;
}

/** Fates needed for a requirement of R Starglitter with `leftover` Starglitter in hand. */
export const fatesFor = (R: number, leftover: number) =>
	Math.max(0, Math.ceil((R - leftover) / STARGLITTER.perFate));
