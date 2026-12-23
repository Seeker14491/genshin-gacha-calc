// The plan after one of its chain milestones (PLAN.md §2.12): each later milestone's pulls, counted
// from the pull that reached the assumed one, however many that took.
//
// Pulling is a Markov chain in the carried state (§2.5), so what follows a milestone depends only on
// the state it leaves. In pull mode that state is known exactly but for the Radiance counter: a
// banner already pulled on is at pity 0 without a guarantee (each objective ends on a featured 5★),
// one not yet pulled on is as the plan starts, and the counter's odds follow from the outcome chains
// alone, with no timing. The rest of the plan is then a plan of its own, from that mixture.
//
// A milestone inside an objective splits it: the copies up to it, then the rest as an objective
// that starts where they leave off. The outcome chains are Markov in their own state, which a copy
// of the target resets (no guarantee, no Fate Point, the course still on the target), so the split
// plan has the same curves as the whole (tested).
//
// With 4★ targets (§2.13) the state a milestone leaves is a mixture over pities, 4★ states and copies,
// so the plan's own DP walks up to the milestone with the clock stopped: `targetsAfter` only cuts the
// card there.
import {
	carryKey,
	initialCarries,
	objectiveKernel,
	type Carry,
	type ModelSettings
} from './kernels';
import type { NormalizedPlan, NormObjective } from './normalize';
import { targetPlan, type TargetPlan } from './targets';
import type { MilestoneRef } from './types';

export interface RestOfPlan {
	/** The plan after the milestone: from the state it leaves, with no 4★s tracked. */
	plan: NormalizedPlan;
	/** The original index of its first objective. */
	first: number;
	/**
	 * Milestones of that objective reached by the assumed one, when the rest starts inside it: its
	 * milestone ids continue from there.
	 */
	offset: number;
}

/**
 * The plan after `ref`, a milestone on its chain (`chain` in state/results.ts): a copy of a
 * character, Chronicled or single-weapon objective, or a two-weapon objective's completion. Null
 * when it names none, and in Starglitter mode, where the Starglitter in hand at the milestone
 * depends on the budget.
 */
export function restOfPlan(
	plan: NormalizedPlan,
	ref: MilestoneRef,
	model: ModelSettings
): RestOfPlan | null {
	if (plan.starglitter) return null;
	const i = plan.objectives.findIndex((o) => o.id === ref.objectiveId);
	if (i < 0) return null;
	const parts = split(plan.objectives[i], ref);
	if (!parts) return null;
	const [head, tail] = parts;

	let carries = new Map<string, { carry: Carry; weight: number }>();
	for (const { carry, weight } of initialCarries(plan))
		carries.set(carryKey(carry), { carry, weight });
	for (const o of [...plan.objectives.slice(0, i), head]) {
		const next = new Map<string, { carry: Carry; weight: number }>();
		for (const { carry, weight } of carries.values()) {
			for (const e of objectiveKernel(o, carry, model).ends) {
				let w = 0;
				for (let n = 0; n < e.byN.length; n++) w += e.byN[n];
				const cur = next.get(e.key);
				if (cur) cur.weight += weight * w;
				else next.set(e.key, { carry: e.carry, weight: weight * w });
			}
		}
		carries = next;
	}

	const states = [...carries.values()];
	const { carry: c0 } = states[0];
	let total = 0;
	for (const { carry, weight } of states) {
		// The chains list only reachable end states, so each has a positive weight.
		if (!(weight > 0)) throw new Error(`End state ${carryKey(carry)} has no weight`);
		const same =
			carry.char.pity === c0.char.pity &&
			carry.char.guaranteed === c0.char.guaranteed &&
			carry.weapon.pity === c0.weapon.pity &&
			carry.weapon.guaranteed === c0.weapon.guaranteed &&
			carry.chron.pity === c0.chron.pity;
		if (!same) throw new Error('End states differ in more than the Radiance counter');
		total += weight;
	}
	const odds: [number, number, number, number] = [0, 0, 0, 0];
	for (const { carry, weight } of states) odds[carry.char.counter] += weight / total;

	const objectives = [...(tail ? [tail] : []), ...plan.objectives.slice(i + 1)];
	return {
		plan: {
			...plan,
			start: {
				character: {
					pity: c0.char.pity,
					guaranteed: c0.char.guaranteed,
					counter: odds,
					fourStar: null
				},
				weapon: { ...c0.weapon, fourStar: null },
				chronicled: { pity: c0.chron.pity, fourStar: null }
			},
			objectives,
			fourStars: [],
			goals: []
		},
		first: tail ? i : i + 1,
		offset: tail ? milestonesUpTo(head) : 0
	};
}

/**
 * A plan with 4★ targets, its pulls counted from `ref`: the cards, cut at the milestone when it is
 * inside one, and how many of the cut card's milestones come before the rest of it. Null when `ref`
 * isn't on the plan's chain.
 */
export function targetsAfter(
	plan: NormalizedPlan,
	ref: MilestoneRef
): { t: TargetPlan; offset: number } | null {
	const i = plan.objectives.findIndex((o) => o.id === ref.objectiveId);
	if (i < 0) return null;
	const t = targetPlan(plan);
	const card = t.cards[i];
	const whole = { t: { ...t, origin: i }, offset: 0 };
	let head;
	let tail;
	let offset;
	if (!card.goals.length) {
		const parts = ref.fourStar === undefined ? split(card.o, ref) : null;
		if (!parts) return null;
		if (!parts[1]) return whole;
		head = { ...card, o: parts[0] };
		tail = { ...card, o: parts[1] };
		offset = milestonesUpTo(parts[0]);
	} else if (card.five || card.goals.length > 1) {
		return ref.level === undefined && ref.fourStar === undefined ? whole : null;
	} else {
		// A card with one 4★ target alone: its copies are the milestones.
		const [{ v, need }] = card.goals;
		const { item, current } = plan.goals[v];
		if (ref.fourStar !== plan.fourStars[item].id || ref.level === undefined) return null;
		offset = ref.level - current;
		if (!Number.isInteger(offset) || offset < 1 || offset > need) return null;
		if (offset === need) return whole;
		head = { ...card, goals: [{ v, need: offset }] };
		tail = card;
	}
	return {
		t: {
			...t,
			cards: [...t.cards.slice(0, i), head, tail, ...t.cards.slice(i + 1)],
			// The cut card is two now, and a target on it is open on both.
			vars: t.vars.map((x) => ({
				...x,
				first: x.first + +(x.first > i),
				last: x.last + +(x.last >= i)
			})),
			origin: i
		},
		offset
	};
}

/** Milestones an objective cut at a copy reaches: its copies. */
function milestonesUpTo(o: NormObjective): number {
	return o.kind === 'weapon' ? o.a : o.kind === 'chronicled' ? o.targets[0].copies : o.copies;
}

/**
 * The objective up to the milestone, and what is left of it after (null when the milestone ends
 * it). Null when the milestone isn't on the plan's chain: the copies of an objective with several
 * targets can come in any order.
 */
function split(o: NormObjective, ref: MilestoneRef): [NormObjective, NormObjective | null] | null {
	const several =
		(o.kind === 'weapon' && o.b > 0) || (o.kind === 'chronicled' && o.targets.length > 1);
	if (several) return ref.level === undefined ? [o, null] : null;
	if (ref.level === undefined) return null;
	if (o.kind === 'weapon') {
		const m = ref.level - o.current.A;
		if (!Number.isInteger(m) || m < 1 || m > o.a) return null;
		if (m === o.a) return [o, null];
		// A copy of A leaves no Fate Point, and the course on A (min-E charts the one weapon wanted).
		return [
			{ ...o, a: m },
			{ ...o, current: { ...o.current, A: ref.level }, a: o.a - m, start: { fp: 0, chart: 'A' } }
		];
	}
	if (o.kind === 'chronicled') {
		const [x] = o.targets;
		const m = ref.level - x.current;
		if (!Number.isInteger(m) || m < 1 || m > x.copies) return null;
		if (m === x.copies) return [o, null];
		// The Designated Item resets its Fate Point.
		return [
			{ ...o, targets: [{ ...x, target: ref.level, copies: m }] },
			{ ...o, targets: [{ ...x, current: ref.level, copies: x.copies - m }], fp: 0, toward: 0 }
		];
	}
	const m = ref.level - o.current;
	if (!Number.isInteger(m) || m < 1 || m > o.copies) return null;
	if (m === o.copies) return [o, null];
	return [
		{ ...o, target: ref.level, copies: m },
		{ ...o, current: ref.level, copies: o.copies - m }
	];
}
