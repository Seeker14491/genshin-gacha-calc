// Engine input and output. The input is plain JSON (share links, worker messages); the output carries
// typed arrays that the worker transfers rather than copies.
import type { Dist } from '../dist/pmf';
import type { Curve } from '../dist/prob';
import type { Counter } from '../model/character';

/** Constellation: −1 = not owned, 0 = C0 … 6 = C6. */
export type ConsLevel = -1 | 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const NOT_OWNED = -1;

export interface CharacterStart {
	/** Pulls since the last 5★ on the Character Event banner, 0–89. */
	pity: number;
	guaranteed: boolean;
	counter: Counter | 'unknown';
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

/** One Weapon Event banner run. Supported from phase 2 (PLAN.md §7). */
export interface WeaponObjective {
	kind: 'weapon';
	id: string;
	primary: WeaponTarget;
	secondary?: WeaponTarget;
	/** Only on the first weapon objective: the live banner's Epitomized Path. */
	banner?: { fatePoints: 0 | 1; charted: 'primary' | 'secondary' };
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
	/** 1-based copy within its objective. */
	copy: number;
	/** Constellation (characters) reached at this milestone. */
	level: number;
	/** P(milestone reached exactly at pull N) for N = pmf.start + i. */
	pmf: Dist;
}

export interface PlanResult {
	modelVersion: string;
	/** False when the input has errors; `milestones` is then empty. */
	ok: boolean;
	issues: Issue[];
	milestones: MilestoneResult[];
}
