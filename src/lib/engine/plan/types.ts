// Engine input and output. The input is plain JSON (share links, worker messages); the output carries
// typed arrays that the worker transfers rather than copies.
import type { Dist } from '../dist/pmf';
import type { Curve } from '../dist/prob';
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

/** One Weapon Event banner run: the primary weapon and optionally the other featured weapon. */
export interface WeaponObjective {
	kind: 'weapon';
	id: string;
	primary: WeaponTarget;
	secondary?: WeaponTarget;
	/** Only on the first weapon objective, the live banner's Epitomized Path. Later banners start fresh. */
	banner?: { fatePoints: 0 | 1; charted: WeaponSlot };
}

export interface ChronicledStart {
	/** Pulls since the last 5★ on the Chronicled Wish, which the Lightrace Wish shares, 0–89. */
	pity: number;
}

/** The Designated Item's type: a character path gives only 5★ characters, a weapon path weapons. */
export type ChronicledPath = 'character' | 'weapon';

/** One Designated Item on a Chronicled Wish or a Lightrace Wish (PLAN.md §1.7). */
export interface ChronicledObjective {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	name: string;
	/** Character path: −1 = not owned, 0–6 = C0–C6. Weapon path: 0 = not owned, 1–5 = R1–R5. */
	current: number;
	/** C0–C6 or R1–R5, above `current`. */
	target: number;
	/**
	 * Only on the first Chronicled objective, the live wish: Fate Points toward this item. One toward
	 * another item is lost when this one is designated.
	 */
	banner?: { fatePoints: 0 | 1 };
	/**
	 * The wish's character pools, which only Starglitter mode reads: its 5★ characters (the
	 * Designated Item among them on a character path) and its 4★ characters. Each defaults to the
	 * latest Chronicled Wish's (`CHRONICLED_POOL`).
	 */
	pool?: { characters5?: number; characters4?: number };
}

export type Objective = CharacterObjective | WeaponObjective | ChronicledObjective;

export interface PlanInput {
	/** `chronicled` defaults to pity 0. */
	start: { character: CharacterStart; weapon: WeaponStart; chronicled?: ChronicledStart };
	/** In plan order; one shared budget, each objective starts on the pull after the previous ends. */
	objectives: Objective[];
	model?: {
		/** Advanced setting: featured chance of a 50/50 at Radiance counter 2, in [0.5, 1]. */
		radianceCounter2Win?: number;
	};
	/**
	 * Count the Starglitter refunded by the plan's own pulls (PLAN.md §2.6). Budgets and curves are
	 * then in fates, with `leftover` Starglitter in hand on top.
	 */
	starglitter?: {
		/** Share of non-target characters already at C6 when the plan starts, 0–1. */
		maxedShare: number;
		/** Starglitter in hand that does not make a whole fate yet. Default 0. */
		leftover?: number;
		/**
		 * The Event Wishes' character pools (an advanced setting): the standard 5★ characters a lost
		 * 50/50 gives, and the Character Event Wish's 4★ characters, its three featured included. Each
		 * defaults to the current figure (`EVENT_POOL`).
		 */
		pool?: { standard5?: number; characters4?: number };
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

/**
 * How a two-weapon objective is pulled: the fixed min-E policy (PLAN.md §2.4), for display. Slots
 * are 'primary' (A) and 'secondary' (B).
 */
export interface WeaponStrategyResult {
	objectiveId: string;
	objectiveIndex: number;
	/** The Fate Point and chart the objective starts with. */
	start: { fatePoint: boolean; charted: WeaponSlot };
	/** The policy's chart before the first pull; `fatePoint` is false when it gives one up. */
	first: { fatePoint: boolean; charted: WeaponSlot };
	/** The policy in words. */
	rules: string[];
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
