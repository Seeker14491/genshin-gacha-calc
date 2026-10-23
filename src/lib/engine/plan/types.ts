// Engine input and output. The input is plain JSON (share links, worker messages); the output carries
// typed arrays that the worker transfers rather than copies.
import type { Dist } from '../dist/pmf';
import type { Curve, Prob } from '../dist/prob';
import type { Counter } from '../model/character';
import type { FiveStarResult } from '../model/history';

/** Constellation: −1 = not owned, 0 = C0 … 6 = C6. */
export type ConsLevel = -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const NOT_OWNED = -1;

export interface CharacterStart {
	/** Pulls since the last 5★ on the Character Event banner, 0–89. */
	pity: number;
	guaranteed: boolean;
	counter: Counter | 'unknown' | CounterEvidence;
}

/**
 * A counter known through the latest Character Event 5★ results: its odds given them, from the
 * long run before the oldest, or from 5.0 (PLAN.md §1.2). They follow the counter-2 setting, which
 * can settle a counter, leave it open, or make the results impossible.
 */
export interface CounterEvidence {
	/** Newest first. */
	recent: FiveStarResult[];
	/** They are every one since 5.0, which started at counter 1. */
	sinceV5?: boolean;
	/** With `sinceV5`: the last 5★ before 5.0 was a lost 50/50, whose guarantee carried over.
	 * Left out when the first result since shows whether it was. */
	lostBeforeV5?: boolean;
}

export interface WeaponStart {
	/** Pulls since the last 5★ on the Weapon Event banner, 0–79. */
	pity: number;
	guaranteed: boolean;
}

export interface CharacterObjective {
	kind: 'character';
	id: string;
	name: string;
	current: ConsLevel;
	/** C0–C6, above `current`. */
	target: number;
}

export interface WeaponTarget {
	name: string;
	/** 0 = not owned, 1–5 = R1–R5. */
	current: number;
	/** R1–R5, above `current`. */
	target: number;
}

export type WeaponSlot = 'primary' | 'secondary';

/**
 * When to give up the Fate Point (or, without one, switch charts) on a two-weapon objective
 * (PLAN.md §2.4). Omitted on the objective: the option recommended for the budget.
 */
export interface FatePointChoice {
	/** Switch before the pull at this pity if no 5★ has dropped yet; 'now' = before the next pull. */
	switchAt: 'never' | 'now' | number;
	/** Without a Fate Point: the chart held until the switch. Omitted: the better one. */
	hold?: WeaponSlot;
	/** The chart after the switch. Omitted: the better one at the budget. */
	to?: WeaponSlot;
}

/** One Weapon Event banner run: the primary weapon and optionally the other featured weapon. */
export interface WeaponObjective {
	kind: 'weapon';
	id: string;
	primary: WeaponTarget;
	secondary?: WeaponTarget;
	/** Only on the first weapon objective, the live banner's Epitomized Path. Later banners start fresh. */
	banner?: { fatePoints: 0 | 1; charted: WeaponSlot };
	/** Two-weapon objectives only. */
	fatePoint?: FatePointChoice;
}

export type Objective = CharacterObjective | WeaponObjective;

export interface PlanInput {
	start: { character: CharacterStart; weapon: WeaponStart };
	/** In plan order; one shared budget, each objective starts on the pull after the previous ends. */
	objectives: Objective[];
	model?: {
		/** Advanced setting: featured chance of a 50/50 at Radiance counter 2, in [0.5, 1]. */
		radianceCounter2Win?: number;
	};
	/**
	 * The committed budget in pulls (fates in Starglitter mode). Only picks recommended strategies;
	 * curves cover every budget.
	 */
	budget?: number;
	/**
	 * Count the Starglitter refunded by the plan's own pulls (PLAN.md §2.6). Budgets and curves are
	 * then in fates, with `leftover` Starglitter in hand on top.
	 */
	starglitter?: {
		/** Share of non-target characters already at C6 when the plan starts, 0–1. */
		maxedShare: number;
		/** Starglitter in hand that does not make a whole fate yet. Default 0. */
		leftover?: number;
	};
}

export interface Issue {
	severity: 'error' | 'warning';
	/** Dotted path of the offending input, e.g. `objectives.1.target`. */
	path: string;
	code: string;
	message: string;
}

export interface MilestoneResult extends Curve {
	id: string;
	objectiveId: string;
	objectiveIndex: number;
	label: string;
	/** 'copy' of one character or weapon, or 'complete' for a two-weapon objective. */
	kind: 'copy' | 'complete';
	/** Weapon objectives: which weapon this copy is of. */
	weapon?: WeaponSlot;
	/** 1-based copy within its character or weapon (0 for 'complete'). */
	copy: number;
	/** Constellation or refinement reached (−1 for 'complete'). */
	level: number;
	/** P(the milestone needs exactly N pulls, or N fates in Starglitter mode) for N = pmf.start + i. */
	pmf: Dist;
}

/** One candidate strategy for a two-weapon objective. Slots are 'primary' (A) / 'secondary' (B). */
export interface StrategyOption {
	/** Chart held from the start (with the Fate Point, if there is one). */
	hold: WeaponSlot;
	/** Chart after the switch; null = never switch. */
	to: WeaponSlot | null;
	/** Switch before the pull at this pity if no 5★ yet; null = never. Equal to the start pity = now. */
	switchAt: number | null;
	/** Objective completion under this option, composed with the earlier objectives (pulls). */
	possibleFrom: number;
	guaranteedFrom: number;
	/**
	 * P(objective complete within the budget); null without a budget. In Starglitter mode, at the
	 * budget's equivalent in pulls.
	 */
	atBudget: Prob | null;
}

export interface WeaponStrategyResult {
	objectiveId: string;
	objectiveIndex: number;
	/** Weapon pity when the objective starts. */
	startPity: number;
	/** Whether the objective starts holding a Fate Point. */
	fatePoint: boolean;
	options: StrategyOption[];
	/** Indices into `options`. `never` keeps the start chart; `now` switches before the first pull. */
	selected: number;
	recommended: number;
	never: number;
	now: number;
	/**
	 * Why `selected` was chosen: the player's explicit choice, the best at the budget, the one option
	 * within 0.1 pp of the best at every budget, or min-E's first move when there is no budget.
	 */
	source: 'explicit' | 'budget' | 'dominant' | 'no-budget';
	/**
	 * Budget in pulls the options are compared at: the budget, or in Starglitter mode its rough
	 * equivalent in pulls (the options themselves are always in pulls). Null without a budget.
	 */
	comparedAt: number | null;
	/** True when options cross by at least 0.1 pp each way, so the choice matters. */
	showControl: boolean;
	/** Rule of thumb: keep holding while at least this many pulls remain (null when it doesn't apply). */
	keepWhileRemaining: number | null;
	/** The min-E policy used after the first 5★, in words. */
	afterFirst: string[];
}

export interface PlanResult {
	modelVersion: string;
	/** Unit of every budget and curve: pulls, or fates in Starglitter mode. */
	unit: 'pulls' | 'fates';
	/** False when the input has errors; `milestones` is then empty. */
	ok: boolean;
	issues: Issue[];
	milestones: MilestoneResult[];
	/** One entry per two-weapon objective. */
	strategies: WeaponStrategyResult[];
}
