// Fate Point switch timing for two-weapon objectives (PLAN.md §2.4).
//
// Candidates: hold the start chart (with its Fate Point, if any) and, if no 5★ has dropped by pity
// k, switch: give up the Fate Point and chart A or B, or chart the other weapon when there is no
// Fate Point. After the first 5★, min-E. Each candidate is a fixed kernel.
//
// Evaluation, composed with the earlier objectives: let O be when the objective starts and R_d the
// pulls still needed after the first 5★ when it came under decision d. With Q_d = O ∗ R_d and g the
// first-interval pmf, a candidate that switches after j pulls has
//     P(complete within N) = Σ_{x ≤ j} g(x)·Q_hold(N − x) + Σ_{x > j} g(x)·Q_to(N − x).
// Building Q_d once per decision (≤ 3) makes every candidate O(1) per budget after O(77) prefix and
// suffix sums, so every candidate is scored at every budget.
import { convolve, cumulative, DistAccumulator, end, pointMass, type Dist } from '../dist/pmf';
import type { Prob } from '../dist/prob';
import { firstIntervalPmf, intervalMax, intervalPmf } from '../model/pity';
import {
	explainMinE,
	minEDecision,
	other,
	type Decision,
	type Slot,
	type WeaponChainResult
} from '../model/weapon';
import { switchSplit, weaponChain, weaponStartState, type ResolvedStrategy } from './kernels';
import { weaponSlot, type NormWeaponObjective } from './normalize';
import type { StrategyOption, WeaponStrategyResult } from './types';

/** Options closer than this to the best at every budget count as dominant (0.1 pp). */
export const CROSSING_THRESHOLD = 0.001;
/**
 * Options within this of the best (10⁻⁶ = 0.0001 pp, invisible at any fixed display precision) are
 * tied; ties go to the preferred option: never, then later switch points. Without it a 4 × 10⁻⁸ gain
 * would recommend "switch at pity 75" over keeping the Fate Point.
 */
export const TIE = 1e-6;

const same = (x: Decision, y: Decision) => x.fp === y.fp && x.chart === y.chart;
const decisionKey = (d: Decision) => `${d.fp}${d.chart}`;

/** Candidates in preference order: never first, then later switch points first. */
export function weaponCandidates(o: NormWeaponObjective, pity: number): ResolvedStrategy[] {
	const M = firstIntervalPmf('weapon', pity).p.length;
	const last = pity + M - 1; // the last k that still leaves a pull before the switch
	const out: ResolvedStrategy[] = [];
	if (o.start.fp === 1) {
		const hold = o.start;
		out.push({ hold, to: null, switchAt: Infinity });
		for (let k = last; k >= pity; k--) {
			for (const chart of [other(hold.chart), hold.chart]) {
				out.push({ hold, to: { fp: 0, chart }, switchAt: k });
			}
		}
	} else {
		const charts: Slot[] = [o.start.chart, other(o.start.chart)];
		for (const X of charts) out.push({ hold: { fp: 0, chart: X }, to: null, switchAt: Infinity });
		// k = pity would equal "never" with the other chart held, so it is left out.
		for (let k = last; k > pity; k--) {
			for (const X of charts) {
				out.push({ hold: { fp: 0, chart: X }, to: { fp: 0, chart: other(X) }, switchAt: k });
			}
		}
	}
	return out;
}

interface Scored {
	strategy: ResolvedStrategy;
	possibleFrom: number;
	guaranteedFrom: number;
}

/** p and q at one budget, each from its own side. */
interface PQ {
	p: number;
	q: number;
}

/** Completion curves of every candidate from one start-time distribution. */
export class CandidateCurves {
	private readonly g: Float64Array;
	private readonly M: number;
	private readonly decisions: Decision[];
	private readonly cdf: Float64Array[] = [];
	private readonly sf: Float64Array[] = [];
	private readonly mass: number[] = [];
	private readonly splits: number[];
	private readonly holdIdx: number[];
	private readonly toIdx: number[];
	/** `at`'s running sums by decision, reused across budgets: pre and suf, of cdf and of sf. */
	private readonly sums: Float64Array[][];

	constructor(
		readonly candidates: ResolvedStrategy[],
		chains: Map<string, WeaponChainResult>,
		O: Dist,
		pity: number
	) {
		const first = firstIntervalPmf('weapon', pity);
		this.g = first.p;
		this.M = first.p.length;
		const keys = [...chains.keys()];
		this.decisions = keys.map((k) => ({ fp: +k[0] as 0 | 1, chart: k[1] as Slot }));
		const f = intervalPmf('weapon');
		const nMax = Math.max(...[...chains.values()].map((c) => c.nMax));
		const acc = keys.map(() => new DistAccumulator());
		let B = O;
		for (let n = 1; n <= nMax; n++) {
			if (n > 1) B = convolve(B, f);
			keys.forEach((k, i) => acc[i].add(B, chains.get(k)!.end[n - 1] ?? 0));
		}
		const Q = acc.map((a) => a.toDist());
		const upTo = Math.max(...Q.map(end));
		for (const q of Q) {
			const { cdf, sf } = cumulative(q, upTo);
			this.cdf.push(cdf);
			this.sf.push(sf);
			let m = 0;
			for (let i = 0; i < q.p.length; i++) m += q.p[i];
			this.mass.push(m);
		}
		const index = (d: Decision) => keys.indexOf(decisionKey(d));
		this.splits = candidates.map((c) => switchSplit(c, pity, this.M));
		this.holdIdx = candidates.map((c) => index(c.hold));
		this.toIdx = candidates.map((c) => (c.to ? index(c.to) : -1));
		this.sums = keys.map(() => [0, 1, 2, 3].map(() => new Float64Array(this.M + 1)));
	}

	/** P and q of every candidate at budget N (q only when `withQ`). */
	at(N: number, withQ: boolean): PQ[] {
		const { M, g } = this;
		// pre[d][j] = Σ_{x ≤ j} g(x)·Q_d(N − x), suf[d][j] = Σ_{x > j} …, and the same for sf.
		for (let d = 0; d < this.decisions.length; d++) {
			const cdf = this.cdf[d];
			const sf = this.sf[d];
			const top = cdf.length - 1;
			const mass = this.mass[d];
			const [p0, p1, q0, q1] = this.sums[d];
			for (let j = 1; j <= M; j++) {
				const y = N - j;
				p0[j] = p0[j - 1] + g[j - 1] * (y < 0 ? 0 : y > top ? mass : cdf[y]);
			}
			for (let j = M - 1; j >= 0; j--) {
				const y = N - j - 1;
				p1[j] = p1[j + 1] + g[j] * (y < 0 ? 0 : y > top ? mass : cdf[y]);
			}
			if (!withQ) continue;
			for (let j = 1; j <= M; j++) {
				const y = N - j;
				q0[j] = q0[j - 1] + g[j - 1] * (y < 0 ? mass : y > top ? 0 : sf[y]);
			}
			for (let j = M - 1; j >= 0; j--) {
				const y = N - j - 1;
				q1[j] = q1[j + 1] + g[j] * (y < 0 ? mass : y > top ? 0 : sf[y]);
			}
		}
		return this.candidates.map((_, c) => {
			const j = this.splits[c];
			const h = this.sums[this.holdIdx[c]];
			const t = this.toIdx[c] >= 0 ? this.sums[this.toIdx[c]] : null;
			const p = h[0][j] + (t ? t[1][j] : 0);
			const q = withQ ? h[2][j] + (t ? t[3][j] : 0) : NaN;
			return { p, q };
		});
	}
}

export function chainsFor(s0: ReturnType<typeof weaponStartState>, candidates: ResolvedStrategy[]) {
	const chains = new Map<string, WeaponChainResult>();
	for (const c of candidates) {
		for (const d of c.to ? [c.hold, c.to] : [c.hold]) {
			const k = decisionKey(d);
			if (!chains.has(k)) chains.set(k, weaponChain(s0, d));
		}
	}
	return chains;
}

/** Exact completion thresholds of each candidate (PLAN.md §2.7, one segment per first-interval piece). */
function scoreSupport(
	candidates: ResolvedStrategy[],
	chains: Map<string, WeaponChainResult>,
	pity: number,
	start: { min: number; max: number }
): Scored[] {
	const M = firstIntervalPmf('weapon', pity).p.length;
	const L = intervalMax('weapon');
	return candidates.map((c) => {
		const j = switchSplit(c, pity, M);
		const segs: [Decision, number, number][] = [];
		if (j > 0) segs.push([c.hold, 1, j]);
		if (j < M) segs.push([c.to!, j + 1, M]);
		let lo = Infinity;
		let hi = -Infinity;
		for (const [d, a, b] of segs) {
			const n = chains.get(decisionKey(d))!.endN;
			lo = Math.min(lo, a + n.min - 1);
			hi = Math.max(hi, b + (n.max - 1) * L);
		}
		return { strategy: c, possibleFrom: start.min + lo, guaranteedFrom: start.max + hi };
	});
}

/** The first candidate (in preference order) within TIE of the best at one budget. */
function bestIndex(scores: PQ[], allowed: (i: number) => boolean = () => true): number {
	let top = -Infinity;
	scores.forEach((s, i) => {
		if (allowed(i)) top = Math.max(top, s.p);
	});
	return scores.findIndex((s, i) => allowed(i) && s.p >= top - TIE);
}

export interface StrategyContext {
	o: NormWeaponObjective;
	objectiveIndex: number;
	pity: number;
	guaranteed: boolean;
	/** When the objective starts (Σ over carried states). */
	start: Dist;
	/** Fewest / most pulls before it starts. */
	startSpan: { min: number; max: number };
	budget: number | null;
}

export function resolveWeaponStrategy(ctx: StrategyContext): {
	strategy: ResolvedStrategy;
	info: WeaponStrategyResult;
} {
	const { o, pity, budget } = ctx;
	const s0 = weaponStartState(o, ctx.guaranteed);
	const candidates = weaponCandidates(o, pity);
	const chains = chainsFor(s0, candidates);
	const scored = scoreSupport(candidates, chains, pity, ctx.startSpan);
	const curves = new CandidateCurves(candidates, chains, ctx.start, pity);

	// Dominance: an option within 0.1 pp of the best at every budget.
	const deficit = new Float64Array(candidates.length);
	const nLo = Math.min(...scored.map((s) => s.possibleFrom));
	const nHi = Math.max(...scored.map((s) => s.guaranteedFrom));
	for (let N = nLo; N < nHi; N++) {
		const at = curves.at(N, false);
		const top = Math.max(...at.map((x) => x.p));
		at.forEach((x, i) => (deficit[i] = Math.max(deficit[i], top - x.p)));
	}
	const dominant = candidates.findIndex((_, i) => deficit[i] <= CROSSING_THRESHOLD);

	const atBudget = budget === null ? null : curves.at(budget, true);
	const probAtBudget = (i: number): Prob | null => {
		if (!atBudget || budget === null) return null;
		if (budget < scored[i].possibleFrom) return { p: 0, q: 1, exact: 'zero' };
		if (budget >= scored[i].guaranteedFrom) return { p: 1, q: 0, exact: 'one' };
		return { p: atBudget[i].p, q: atBudget[i].q, exact: null };
	};
	// Comparisons at the budget use the exact flags first, then p / q.
	const budgetPQ = atBudget
		? candidates.map((_, i) => {
				const pr = probAtBudget(i)!;
				return { p: pr.p, q: pr.q };
			})
		: null;
	const pick = (allowed: (i: number) => boolean): number => {
		if (budgetPQ) return bestIndex(budgetPQ, allowed);
		return candidates.findIndex((_, i) => allowed(i));
	};

	// min-E's own first move, for plans without a budget.
	const firstMove = minEDecision(s0);
	const isNever = (i: number) => candidates[i].to === null;
	const isNow = (i: number) =>
		o.start.fp === 1
			? candidates[i].switchAt === pity
			: isNever(i) && candidates[i].hold.chart !== o.start.chart;
	const minEIndex =
		o.start.fp === 1 && !same(firstMove, o.start)
			? candidates.findIndex((c, i) => isNow(i) && same(c.to!, firstMove))
			: candidates.findIndex((c) => c.to === null && c.hold.chart === firstMove.chart);

	let recommended: number;
	let source: WeaponStrategyResult['source'];
	if (dominant >= 0) {
		recommended = dominant;
		source = 'dominant';
	} else if (budgetPQ) {
		recommended = pick(() => true);
		source = 'budget';
	} else {
		recommended = minEIndex;
		source = 'no-budget';
	}

	let selected = recommended;
	if (o.choice) {
		selected = explicitIndex(o, candidates, pity, pick);
		source = 'explicit';
	}

	// "Never" / "Now" framed around the selected option's chart when there is no Fate Point.
	const frame = candidates[selected].hold.chart;
	const never =
		o.start.fp === 1 ? 0 : candidates.findIndex((c) => c.to === null && c.hold.chart === frame);
	const now =
		o.start.fp === 1
			? pick(isNow)
			: candidates.findIndex((c) => c.to === null && c.hold.chart === other(frame));

	const options: StrategyOption[] = candidates.map((c, i) => ({
		hold: weaponSlot(c.hold.chart),
		to: c.to ? weaponSlot(c.to.chart) : null,
		switchAt: Number.isFinite(c.switchAt) && c.to ? c.switchAt : null,
		possibleFrom: scored[i].possibleFrom,
		guaranteedFrom: scored[i].guaranteedFrom,
		atBudget: probAtBudget(i)
	}));

	return {
		strategy: candidates[selected],
		info: {
			objectiveId: o.id,
			objectiveIndex: ctx.objectiveIndex,
			startPity: pity,
			fatePoint: o.start.fp === 1,
			options,
			selected,
			recommended,
			never,
			now,
			source,
			comparedAt: budget,
			// An explicit choice that isn't as good as the dominant option keeps the control, so it can
			// be reset to the recommendation.
			showControl: dominant < 0 || deficit[selected] > CROSSING_THRESHOLD,
			keepWhileRemaining: dominant < 0 ? ruleOfThumb(o, candidates, chains, pity) : null,
			afterFirst: explainMinE(o.a, o.b, o.names)
		}
	};
}

function explicitIndex(
	o: NormWeaponObjective,
	candidates: ResolvedStrategy[],
	pity: number,
	pick: (allowed: (i: number) => boolean) => number
): number {
	const choice = o.choice!;
	const M = firstIntervalPmf('weapon', pity).p.length;
	let k = choice.switchAt;
	if (typeof k === 'number') {
		if (k <= pity) k = 'now';
		else if (k > pity + M - 1) k = 'never';
	}
	const c = (i: number) => candidates[i];
	if (o.start.fp === 1) {
		const toOk = (i: number) => !choice.to || c(i).to?.chart === choice.to;
		if (k === 'never') return 0;
		if (k === 'now') return pick((i) => c(i).switchAt === pity && toOk(i));
		return pick((i) => c(i).switchAt === k && toOk(i));
	}
	const holdOk = (i: number) =>
		(!choice.hold || c(i).hold.chart === choice.hold) &&
		(!choice.to || !c(i).to || c(i).to!.chart === choice.to);
	// A timed switch to the chart already held never happens: it is "never" with that chart.
	const redundant = typeof k === 'number' && !!choice.hold && choice.to === choice.hold;
	if (k === 'never' || redundant) return pick((i) => c(i).to === null && holdOk(i));
	if (k === 'now') {
		// Switching before the first pull = charting the switch target from the start.
		const target = choice.to ?? (choice.hold ? other(choice.hold) : undefined);
		return pick((i) => c(i).to === null && (!target || c(i).hold.chart === target));
	}
	return pick((i) => c(i).switchAt === k && holdOk(i));
}

/**
 * "Keep holding while at least T pulls remain": for the objective on its own, the remaining budget
 * at the best switch point, R − (k − p₀), is nearly constant across budgets. Returns the most
 * common value, or null when no budget prefers a timed switch.
 */
function ruleOfThumb(
	o: NormWeaponObjective,
	candidates: ResolvedStrategy[],
	chains: Map<string, WeaponChainResult>,
	pity: number
): number | null {
	const curves = new CandidateCurves(candidates, chains, pointMass(0), pity);
	const scored = scoreSupport(candidates, chains, pity, { min: 0, max: 0 });
	const hi = Math.max(...scored.map((s) => s.guaranteedFrom));
	const counts = new Map<number, number>();
	for (let R = 1; R < hi; R++) {
		const at = curves.at(R, true);
		const b = bestIndex(at);
		const c = candidates[b];
		if (c.to && c.switchAt > pity) {
			const T = R - (c.switchAt - pity);
			counts.set(T, (counts.get(T) ?? 0) + 1);
		}
	}
	let best: number | null = null;
	let n = 0;
	for (const [T, m] of counts) {
		if (m > n) [best, n] = [T, m];
	}
	return n >= 3 ? best : null;
}
