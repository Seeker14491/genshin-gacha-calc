// Validation → canonical plan, plus user-facing issues.
import { counterPrior, type Counter } from '../model/character';
import {
	counterOdds,
	evidenceStart,
	FIVE_STAR_RESULTS,
	MAX_HISTORY,
	replayHistory,
	type CounterOdds
} from '../model/history';
import { COUNTER2_WIN_RANGE, DEFAULT_COUNTER2_WIN, MAX_PITY_INPUT } from '../model/params';
import { MAX_WEAPON_COPIES, type Decision, type Slot } from '../model/weapon';
import { NOT_OWNED, type Issue, type PlanInput, type WeaponSlot, type WeaponTarget } from './types';

export interface NormCharacterObjective {
	kind: 'character';
	id: string;
	name: string;
	/** Constellation before the plan (−1 = not owned). */
	current: number;
	target: number;
	/** Copies to pull: target − current. */
	copies: number;
}

export interface NormWeaponChoice {
	switchAt: 'never' | 'now' | number;
	hold?: Slot;
	to?: Slot;
}

/** A = the primary weapon, B = the other featured weapon (wanted only when `b` > 0). */
export interface NormWeaponObjective {
	kind: 'weapon';
	id: string;
	names: { A: string; B: string };
	/** Refinement before the plan (0 = not owned). */
	current: { A: number; B: number };
	/** Copies still needed at the start; b = 0 for a single-weapon objective. */
	a: number;
	b: number;
	/** Fate Points and chart when the objective starts (the live banner for the first one). */
	start: Decision;
	/** Explicit Fate Point choice; null = recommended. Two-weapon objectives only. */
	choice: NormWeaponChoice | null;
}

export type NormObjective = NormCharacterObjective | NormWeaponObjective;

export const slotOf = (w: WeaponSlot): Slot => (w === 'primary' ? 'A' : 'B');
export const weaponSlot = (s: Slot): WeaponSlot => (s === 'A' ? 'primary' : 'secondary');

/** Milestone count: copies, plus "complete" for two-weapon objectives. */
export function milestoneCount(o: NormObjective): number {
	return o.kind === 'character' ? o.copies : o.a + o.b + (o.b > 0 ? 1 : 0);
}

export interface NormalizedPlan {
	counter2Win: number;
	/** Committed budget in pulls (fates in Starglitter mode), if any. */
	budget: number | null;
	/** Starglitter mode: the slider t and the Starglitter in hand. */
	starglitter: { t: number; leftover: number } | null;
	start: {
		/** A known counter, or the odds of each: the Unknown prior, or given the latest 5★s. */
		character: { pity: number; guaranteed: boolean; counter: Counter | CounterOdds };
		weapon: { pity: number; guaranteed: boolean };
	};
	objectives: NormObjective[];
}

const isInt = (x: unknown): x is number => typeof x === 'number' && Number.isInteger(x);

export function normalizePlan(input: PlanInput): { plan: NormalizedPlan | null; issues: Issue[] } {
	const issues: Issue[] = [];
	const error = (path: string, code: string, message: string) =>
		issues.push({ severity: 'error', path, code, message });
	const warn = (path: string, code: string, message: string) =>
		issues.push({ severity: 'warning', path, code, message });

	const counter2Win = input.model?.radianceCounter2Win ?? DEFAULT_COUNTER2_WIN;
	const [w2Min, w2Max] = COUNTER2_WIN_RANGE;
	const w2Valid = typeof counter2Win === 'number' && counter2Win >= w2Min && counter2Win <= w2Max;
	if (!w2Valid) {
		error(
			'model.radianceCounter2Win',
			'counter2-range',
			`The 50/50 win chance at Radiance counter 2 must be between ${w2Min * 100}% and ${w2Max * 100}%.`
		);
	}

	const ch = input.start.character;
	if (!isInt(ch.pity) || ch.pity < 0 || ch.pity > MAX_PITY_INPUT.character) {
		error(
			'start.character.pity',
			'pity-range',
			`Character pity must be a whole number from 0 to ${MAX_PITY_INPUT.character}.`
		);
	}
	let counter: Counter | CounterOdds | null = null;
	const c = ch.counter;
	if (typeof c === 'object' && c !== null) {
		const { recent, sinceV5 = false, lostBeforeV5 } = c;
		const start =
			Array.isArray(recent) &&
			recent.length <= MAX_HISTORY &&
			recent.every((r) => FIVE_STAR_RESULTS.includes(r)) &&
			typeof sinceV5 === 'boolean' &&
			(lostBeforeV5 === undefined || typeof lostBeforeV5 === 'boolean')
				? evidenceStart(recent, { sinceV5, lostBeforeV5 })
				: undefined;
		if (start === undefined) {
			error(
				'start.character.counter',
				'counter-results',
				`The 5★ results behind the counter must each be featured, lost or Radiance, at most ${MAX_HISTORY}.`
			);
		} else if (start === null) {
			error(
				'start.character.counter',
				'counter-start',
				'Answer in Find my counter whether your last 5★ before 5.0 was a lost 50/50.'
			);
		} else if (w2Valid) {
			const replay = replayHistory(recent, { ...start, counter2Win });
			if (replay.warnings) {
				error(
					'start.character.counter',
					'counter-results-impossible',
					'Your 5★ results for the counter include an impossible step. Fix it in Find my counter.'
				);
			} else if (replay.guaranteed !== null && replay.guaranteed !== ch.guaranteed) {
				error(
					'start.character.counter',
					'counter-results-guarantee',
					!recent.length
						? replay.guaranteed
							? 'Your last 5★ before 5.0 was a lost 50/50, with none since, so the next one is guaranteed featured.'
							: 'With no 5★ since 5.0 and no 50/50 lost before it, the next one is not guaranteed.'
						: replay.guaranteed
							? 'Your latest 5★ was a lost 50/50, so the next one is guaranteed featured.'
							: 'Your latest 5★ was not a lost 50/50, so the next one is not guaranteed.'
				);
			} else counter = counterOdds(recent, counter2Win, ch.guaranteed, start);
		}
	} else if (c === 'unknown') {
		if (w2Valid) counter = counterPrior(counter2Win, ch.guaranteed);
	} else if (isInt(c) && c >= 0 && c <= 3) {
		counter = c;
	} else {
		error(
			'start.character.counter',
			'counter-range',
			'The Radiance counter must be 0–3 or Unknown.'
		);
	}
	if (ch.guaranteed && ch.counter === 0) {
		error(
			'start.character.counter',
			'guaranteed-counter-0',
			'A guarantee comes from a lost 50/50, which raises the counter to at least 1.'
		);
	}

	const wp = input.start.weapon;
	if (!isInt(wp.pity) || wp.pity < 0 || wp.pity > MAX_PITY_INPUT.weapon) {
		error(
			'start.weapon.pity',
			'pity-range',
			`Weapon pity must be a whole number from 0 to ${MAX_PITY_INPUT.weapon}.`
		);
	} else if (wp.pity >= 76) {
		warn(
			'start.weapon.pity',
			'weapon-pity-certain',
			'In the model the weapon rate reaches 100% at pull 77, so your next pull is a certain 5★.'
		);
	}

	let starglitter: NormalizedPlan['starglitter'] = null;
	if (input.starglitter) {
		const t = input.starglitter.maxedShare;
		const leftover = input.starglitter.leftover ?? 0;
		if (typeof t !== 'number' || !(t >= 0 && t <= 1)) {
			error('starglitter.maxedShare', 'maxed-share', 'The share at C6 must be from 0% to 100%.');
		} else if (!isInt(leftover) || leftover < 0) {
			error(
				'starglitter.leftover',
				'leftover-range',
				'Starglitter in hand must be a whole number, 0 or more.'
			);
		} else starglitter = { t, leftover };
	}

	const budget = input.budget ?? null;
	if (budget !== null && (!isInt(budget) || budget < 0)) {
		const unit = input.starglitter ? 'fates' : 'pulls';
		error('budget', 'budget-range', `The budget must be a whole number of ${unit}.`);
	}

	const objectives: NormObjective[] = [];
	const seen = new Set<string>();
	let firstWeapon = true;
	input.objectives.forEach((o, i) => {
		const path = `objectives.${i}`;
		if (!o.id || seen.has(o.id))
			error(`${path}.id`, 'objective-id', 'Each objective needs a unique id.');
		seen.add(o.id);
		if (o.kind === 'weapon') {
			const target = (t: WeaponTarget | undefined, sub: string): [number, number] | null => {
				if (!t) return [0, 0];
				if (!isInt(t.current) || t.current < 0 || t.current > MAX_WEAPON_COPIES) {
					error(
						`${path}.${sub}.current`,
						'refine-range',
						'Current refinement must be None or R1–R5.'
					);
					return null;
				}
				if (!isInt(t.target) || t.target < 1 || t.target > MAX_WEAPON_COPIES) {
					error(`${path}.${sub}.target`, 'refine-range', 'Target refinement must be R1–R5.');
					return null;
				}
				if (t.target <= t.current) {
					error(
						`${path}.${sub}.target`,
						'target-not-above-current',
						'The target must be above the current refinement.'
					);
					return null;
				}
				return [t.current, t.target - t.current];
			};
			const A = target(o.primary, 'primary');
			const B = target(o.secondary, 'secondary');
			let start: Decision = { fp: 0, chart: 'A' };
			if (o.banner) {
				if (!firstWeapon) {
					warn(
						`${path}.banner`,
						'banner-not-live',
						'Only the first weapon objective is on the live banner; later banners start with 0 Fate Points.'
					);
				} else if (o.banner.fatePoints !== 0 && o.banner.fatePoints !== 1) {
					error(`${path}.banner.fatePoints`, 'fate-points', 'Fate Points must be 0 or 1.');
				} else {
					start = { fp: o.banner.fatePoints, chart: slotOf(o.banner.charted) };
				}
			}
			firstWeapon = false;
			let choice: NormWeaponChoice | null = null;
			if (o.fatePoint) {
				const k = o.fatePoint.switchAt;
				if (!o.secondary) {
					warn(
						`${path}.fatePoint`,
						'fate-point-single',
						'A Fate Point choice only applies when both featured weapons are wanted.'
					);
				} else if (k !== 'never' && k !== 'now' && !(isInt(k) && k >= 0 && k <= 79)) {
					error(`${path}.fatePoint.switchAt`, 'switch-pity', 'The switch pity must be 0–79.');
				} else {
					choice = {
						switchAt: k,
						hold: o.fatePoint.hold && slotOf(o.fatePoint.hold),
						to: o.fatePoint.to && slotOf(o.fatePoint.to)
					};
				}
			}
			if (!A || !B) return;
			objectives.push({
				kind: 'weapon',
				id: o.id,
				names: {
					A: o.primary.name.trim() || `Weapon ${i + 1}`,
					B: o.secondary?.name.trim() || 'Other featured weapon'
				},
				current: { A: A[0], B: B[0] },
				a: A[1],
				b: B[1],
				start,
				choice
			});
			return;
		}
		const { current, target } = o;
		if (!isInt(current) || current < NOT_OWNED || current > 6) {
			error(`${path}.current`, 'cons-range', 'Current constellation must be Not owned or C0–C6.');
			return;
		}
		if (!isInt(target) || target < 0 || target > 6) {
			error(`${path}.target`, 'cons-range', 'Target constellation must be C0–C6.');
			return;
		}
		if (target <= current) {
			error(
				`${path}.target`,
				'target-not-above-current',
				'The target must be above the current constellation.'
			);
			return;
		}
		const name = o.name.trim() || `Character ${i + 1}`;
		objectives.push({
			kind: 'character',
			id: o.id,
			name,
			current,
			target,
			copies: target - current
		});
	});

	if (issues.some((x) => x.severity === 'error')) return { plan: null, issues };
	return {
		plan: {
			counter2Win,
			budget,
			starglitter,
			start: {
				character: { pity: ch.pity, guaranteed: ch.guaranteed, counter: counter! },
				weapon: { pity: wp.pity, guaranteed: wp.guaranteed }
			},
			objectives
		},
		issues
	};
}

/** Input issues only, cheap enough to run on every keystroke on the main thread. */
export function validatePlan(input: PlanInput): Issue[] {
	return normalizePlan(input).issues;
}
