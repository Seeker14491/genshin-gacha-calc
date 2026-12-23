// Engine input and output. The input is plain JSON (share links, worker messages); the output carries
// typed arrays that the worker transfers rather than copies.
import type { Dist } from '../dist/pmf';
import type { Between, Curve } from '../dist/prob';
import type { Counter } from '../model/character';
import type { FiveStarResult } from '../model/history';

/** Constellation: −1 = not owned, 0 = C0 … 6 = C6. */
export type ConsLevel = -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6;
/** Current constellations of a Character Event phase's three featured 4★s, in any order. */
export type FeaturedFourStars = [ConsLevel, ConsLevel, ConsLevel];

export const NOT_OWNED = -1;

/**
 * A banner's 4★ state (PLAN.md §1.8): pulls since the last 4★ (0–9, or 0–8 on the weapon banner) and
 * whether the next 4★ is guaranteed featured (never on the Chronicled Wish). Used for Starglitter
 * and tracked 4★s. The hard-pity value represents a 4★ pushed back by a 5★.
 */
export interface FourStarStart {
	pity: number;
	guaranteed: boolean;
}

export interface CharacterStart {
	/** Pulls since the last 5★ on the Character Event banner, 0–89. */
	pity: number;
	guaranteed: boolean;
	counter: Counter | 'unknown' | CounterEvidence;
	fourStar?: FourStarStart;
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
	fourStar?: FourStarStart;
}

export interface CharacterObjective {
	kind: 'character';
	id: string;
	name: string;
	current: ConsLevel;
	/** C0–C6, above `current`. */
	target: number;
	/**
	 * On the same phase as the previous character objective (PLAN.md §1.7): its banner features the
	 * same three 4★ characters, so Starglitter mode carries their copies over and a tracked 4★ takes
	 * the same role. Weapon and Chronicled objectives in between don't break the link. Ignored on the
	 * first character objective. Default false: a fresh trio.
	 */
	samePhase?: boolean;
	/** Starglitter only, on the first character card of a phase. Omit to use the C6 slider. */
	featured4?: FeaturedFourStars;
	/**
	 * Id of the first weapon on this phase if it precedes the first character.
	 * Read only on the phase's first character objective with Starglitter enabled.
	 */
	trioFromWeapon?: string;
	/** False: only the card's 4★ targets are wanted (`FourStarTrack.goal`), and the levels are unread. */
	fiveStar?: false;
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
	/** As on a character objective. */
	fiveStar?: false;
}

export interface ChronicledStart {
	/** Pulls since the last 5★ on the Chronicled Wish, which the Lightrace Wish shares, 0–89. */
	pity: number;
	/** Its 4★ pity; the wish has no 4★ guarantee. */
	fourStar?: { pity: number };
}

/** The Designated Item's type: a character path gives only 5★ characters, a weapon path weapons. */
export type ChronicledPath = 'character' | 'weapon';

/** One item a Chronicled card wants. */
export interface ChronicledTarget {
	name: string;
	/** Character path: −1 = not owned, 0–6 = C0–C6. Weapon path: 0 = not owned, 1–5 = R1–R5. */
	current: number;
	/** C0–C6 or R1–R5, above `current`. */
	target: number;
}

/**
 * The items wanted from one Chronicled Wish or Lightrace Wish, all on one path (PLAN.md §1.7). With
 * two or more, the card designates them by min-E: the fewest 5★s on average to finish it.
 */
export interface ChronicledObjective {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	/** In the card's order, which breaks min-E's ties. */
	targets: ChronicledTarget[];
	/**
	 * Only on the first Chronicled objective, the live wish: a Fate Point toward target `toward`
	 * (default 0). One toward an item the card doesn't want is lost on designating, as 0 is.
	 */
	banner?: { fatePoints: 0 | 1; toward?: number };
	/**
	 * The wish's pools: its 5★ characters and 5★ weapons (the targets among them), its 4★ characters
	 * and its 4★ weapons. The 5★ count of the path's type decides what a non-designated 5★ gives:
	 * read with two or more targets, and on a character path in Starglitter mode. Starglitter mode
	 * reads the 4★ characters, and a tracked 4★ in its list the 4★ count of its type. Each defaults
	 * to the latest Chronicled Wish's (`CHRONICLED_POOL`).
	 */
	pool?: { characters5?: number; weapons5?: number; characters4?: number; weapons4?: number };
	/** As on a character objective; the targets are then unread. */
	fiveStar?: false;
}

export type Objective = CharacterObjective | WeaponObjective | ChronicledObjective;

export type FourStarType = 'character' | 'weapon';

/**
 * A tracked 4★'s role on one objective's banner (PLAN.md §1.8). On an Event objective: one of its
 * featured 4★s, an off-banner drop, or not dropping there (a limited weapon not featured, a character
 * in its debut version). On a Chronicled objective: in the wish's 4★ list, or not.
 */
export type FourStarRole = 'featured' | 'off-banner' | 'in-list' | 'none';

/**
 * A 4★ the plan can pull for (PLAN.md §1.9): a card is done when its 5★s and every target on it are.
 */
export interface FourStarGoal {
	/** The objective whose card it is on: an Event Wish that features the 4★, or a list it is in. */
	on: string;
	/** Levels as on a card of the 4★'s type: −1 or 0 = not owned, then C0–C6 or R1–R5. */
	current: number;
	target: number;
}

/**
 * A 4★ whose copies from the plan's pulls are counted (PLAN.md §1.8). Its name is the views' alone,
 * so it isn't part of the input: renaming it computes nothing.
 */
export interface FourStarTrack {
	id: string;
	type: FourStarType;
	/** By objective id; a missing entry takes the default (`defaultFourStarRole`). */
	roles?: Record<string, FourStarRole>;
	/**
	 * A weapon's copies to count up to, past R5 for more than one of it (`WEAPON_COPIES_RANGE`).
	 * Default 5. A character counts to C6 whatever it says.
	 */
	copies?: number;
	/** The plan pulls until it reaches a level. Not in Starglitter mode. */
	goal?: FourStarGoal;
}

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
	 * The Event Wishes' pools (an advanced setting): the standard 5★ characters a lost 50/50 gives,
	 * the Character Event Wish's 4★ characters (its three featured included) and the standard 4★
	 * weapons. Starglitter mode reads the characters, tracked 4★s the 4★s. Each defaults to the
	 * current figure (`EVENT_POOL`).
	 */
	pools?: { standard5?: number; characters4?: number; weapons4?: number };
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
	/** 4★s whose expected copies from the plan's pulls are counted (PLAN.md §1.8). */
	fourStars?: FourStarTrack[];
}

/**
 * A milestone on the plan's chain, assumed reached (PLAN.md §2.12): the copy that brings a
 * character, single-target Chronicled or single-weapon objective to `level` (C0–C6 or R1–R5), or
 * the completion of an objective with several targets (`level` left out). On an objective that wants
 * one 4★ alone, the 4★'s copies: `fourStar` is its id and `level` the one it reaches.
 */
export interface MilestoneRef {
	objectiveId: string;
	level?: number;
	fourStar?: string;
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
	/** 'copy' of one character or weapon, or 'complete' for an objective with several targets. */
	kind: 'copy' | 'complete';
	/**
	 * Objectives with several targets: which one this copy is of, in the card's order (a two-weapon
	 * objective's primary weapon is 0).
	 */
	target?: number;
	/** 1-based copy within its character or weapon (0 for 'complete'). */
	copy: number;
	/** Constellation or refinement reached (−1 for 'complete'). */
	level: number;
	/**
	 * A 4★ target's copy: the tracked 4★'s id. Its label is a stand-in, as names of 4★s aren't part of
	 * the input.
	 */
	fourStar?: string;
	/**
	 * On the completion of an objective with 4★ targets: their ids. Its label names its 5★s alone, ''
	 * without any.
	 */
	fourStars?: string[];
	/** P(the milestone needs exactly N pulls, or N fates in Starglitter mode) for N = pmf.start + i. */
	pmf: Dist;
	/**
	 * A tracked 4★'s copy milestone: the pulls that can give a copy (`FourStarResult.copyPulls`). Its
	 * pmf is exactly 0 outside them.
	 */
	copyPulls?: readonly CopyPulls[];
}

/** Pulls `from` … `to`, both included. */
export interface CopyPulls {
	from: number;
	to: number;
}

/**
 * How a two-weapon objective is pulled: the fixed min-E policy (PLAN.md §2.4), for display. Slots
 * are 'primary' (A) and 'secondary' (B).
 */
export interface WeaponStrategyResult {
	kind: 'weapon';
	objectiveId: string;
	objectiveIndex: number;
	/** The Fate Point and chart the objective starts with. */
	start: { fatePoint: boolean; charted: WeaponSlot };
	/** The policy's chart before the first pull; `fatePoint` is false when it gives one up. */
	first: { fatePoint: boolean; charted: WeaponSlot };
	/** The policy in words. */
	rules: string[];
}

/**
 * How a Chronicled card with several targets designates them: min-E (PLAN.md §1.7), for display.
 * Targets are indices in the card's order.
 */
export interface ChronicledStrategyResult {
	kind: 'chronicled';
	objectiveId: string;
	objectiveIndex: number;
	/**
	 * The targets' names in the input it was worked out from: while a newer result is on its way,
	 * the card's own may have moved (a target removed before them).
	 */
	names: string[];
	/** The Fate Point the card starts with, toward `toward` when there is one. */
	start: { fatePoint: boolean; toward: number };
	/** Min-E's move before the first pull; `fatePoint` is false when it gives one up. */
	first: { fatePoint: boolean; designated: number };
	/** The policy in words. */
	rules: string[];
}

export type StrategyResult = WeaponStrategyResult | ChronicledStrategyResult;

/**
 * An objective with several targets part of the way (two weapons, or a Chronicled card's targets):
 * they can finish in any order, so one finished target is not a step of the plan's milestone order
 * (PLAN.md §2.2).
 */
export interface ProgressResult {
	objectiveId: string;
	objectiveIndex: number;
	/** What its targets are. */
	of: 'character' | 'weapon';
	/**
	 * finished[j]: at least j + 1 of its targets finished, j = 0 … targets − 2. Each lies inside the
	 * one before, and the objective's completion inside the last.
	 */
	finished: Curve[];
	/**
	 * The steps before completion, partitioning "at least one finished, not all": with two targets by
	 * target, `steps[t]` = target t finished and the other not; with more by count, `steps[j]` =
	 * exactly j + 1 finished. With 5★s and 4★ targets by part: only the 5★s finished, then only the
	 * 4★ targets, whatever each part holds.
	 */
	by: 'target' | 'count' | 'part';
	steps: Between[];
}

/** Expected copies of one tracked 4★ from the plan's pulls (PLAN.md §2.10). */
export interface FourStarResult {
	id: string;
	type: FourStarType;
	/**
	 * E[copies within N pulls] for N = 0 … the plan's last guarantee; flat at `total` after it. With a
	 * 4★ target in the plan, to where next to nothing is still pulling (`tail`).
	 */
	expected: Float64Array;
	/** By the plan's end. */
	total: number;
	/**
	 * The plan-end copies from each objective's pulls, in plan order. `tail`, from the first 4★ target
	 * on, is the chance the objective wasn't done where the counts stop.
	 */
	byObjective: { objectiveId: string; role: FourStarRole; total: number; tail?: number }[];
	/** The most copies counted: 7 (C6) for a character, 5 (R5) or more for a weapon (PLAN.md §2.11). */
	cap: number;
	/**
	 * The pulls that can give a copy, in order and apart: those of the objectives the item is counted
	 * on, each from the first pull it can start on to the one before the last it can end on (that one
	 * is its 5★). From the exact support analysis, so no pull outside them gives a copy, whatever the
	 * floating point says; inside them a chance can still be 0 (PLAN.md §2.11).
	 */
	copyPulls: CopyPulls[];
	/**
	 * P(exactly c copies within N pulls) at [N·(cap + 1) + c], for N = 0 … the plan's last guarantee
	 * (flat after it) and c = 0 … cap, the last meaning cap or more. Null until counted: the engine
	 * gives the expected copies first (fourStarTask).
	 */
	dist: Float64Array | null;
	/**
	 * P(pull N gives a copy, with c copies before it), in the same layout and 0 at c = cap: the
	 * chance the (c + 1)-th copy comes on pull N, summed directly rather than differenced from
	 * `dist`. Null exactly when `dist` is.
	 */
	gain: Float64Array | null;
	/**
	 * With a 4★ target in the plan: P(still pulling) at the last count, which bounds what is left out.
	 * Unless it is next to nothing, `total` is only a lower bound.
	 */
	tail?: number;
	/** The copies a target needs of this 4★, which the plan therefore doesn't end without. */
	needed?: number;
	/** The counts would take too long with this plan's 4★ targets: `dist` stays null. */
	uncounted?: true;
}

export interface PlanResult {
	modelVersion: string;
	/** Unit of every budget and curve: pulls, or fates in Starglitter mode. */
	unit: 'pulls' | 'fates';
	/** False when the input has errors; `milestones` is then empty. */
	ok: boolean;
	issues: Issue[];
	milestones: MilestoneResult[];
	/** One entry per objective with several targets. */
	strategies: StrategyResult[];
	/** One entry per objective with several targets. */
	progress: ProgressResult[];
}
