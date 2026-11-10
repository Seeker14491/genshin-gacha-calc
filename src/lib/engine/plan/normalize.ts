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
import {
	CHRONICLED_POOL,
	COUNTER2_WIN_RANGE,
	DEFAULT_COUNTER2_WIN,
	EVENT_POOL,
	eventPools,
	MAX_PITY_INPUT,
	type EventPools
} from '../model/params';
import { MAX_WEAPON_COPIES, type Decision, type Slot } from '../model/weapon';
import {
	NOT_OWNED,
	type ChronicledPath,
	type Issue,
	type PlanInput,
	type WeaponSlot,
	type WeaponTarget
} from './types';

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
}

/** One Designated Item on a Chronicled or Lightrace Wish. */
export interface NormChronicledObjective {
	kind: 'chronicled';
	id: string;
	path: ChronicledPath;
	name: string;
	/** Constellation (−1 = not owned) or refinement (0 = not owned) before the plan. */
	current: number;
	target: number;
	/** Copies to pull: target − current. */
	copies: number;
	/** Fate Points toward the item when the objective starts (from the live wish for the first). */
	fp: 0 | 1;
	/** The wish's 5★ and 4★ characters (Starglitter mode). */
	pool: { characters5: number; characters4: number };
}

export type NormObjective = NormCharacterObjective | NormWeaponObjective | NormChronicledObjective;

export const slotOf = (w: WeaponSlot): Slot => (w === 'primary' ? 'A' : 'B');
export const weaponSlot = (s: Slot): WeaponSlot => (s === 'A' ? 'primary' : 'secondary');

/** Milestone count: copies, plus "complete" for two-weapon objectives. */
export function milestoneCount(o: NormObjective): number {
	return o.kind === 'weapon' ? o.a + o.b + (o.b > 0 ? 1 : 0) : o.copies;
}

export interface NormalizedPlan {
	counter2Win: number;
	/** Starglitter mode: the slider t, the Starglitter in hand and the Event Wishes' pools. */
	starglitter: { t: number; leftover: number; pools: EventPools } | null;
	start: {
		/** A known counter, or the odds of each: the Unknown prior, or given the latest 5★s. */
		character: { pity: number; guaranteed: boolean; counter: Counter | CounterOdds };
		weapon: { pity: number; guaranteed: boolean };
		chronicled: { pity: number };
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

	const chronicledPity = input.start.chronicled?.pity ?? 0;
	if (!isInt(chronicledPity) || chronicledPity < 0 || chronicledPity > MAX_PITY_INPUT.chronicled) {
		error(
			'start.chronicled.pity',
			'pity-range',
			`Chronicled Wish pity must be a whole number from 0 to ${MAX_PITY_INPUT.chronicled}.`
		);
	}

	let starglitter: NormalizedPlan['starglitter'] = null;
	if (input.starglitter) {
		const t = input.starglitter.maxedShare;
		const leftover = input.starglitter.leftover ?? 0;
		let valid = true;
		if (typeof t !== 'number' || !(t >= 0 && t <= 1)) {
			valid = false;
			error('starglitter.maxedShare', 'maxed-share', 'The share at C6 must be from 0% to 100%.');
		}
		if (!isInt(leftover) || leftover < 0) {
			valid = false;
			error(
				'starglitter.leftover',
				'leftover-range',
				'Starglitter in hand must be a whole number, 0 or more.'
			);
		}
		const pool: { standard5: number; characters4: number } = { ...EVENT_POOL.default };
		for (const [field, what] of [
			['standard5', 'Standard 5★ characters'],
			['characters4', '4★ characters']
		] as const) {
			const x = input.starglitter.pool?.[field] ?? pool[field];
			const [lo, hi] = EVENT_POOL.range[field];
			if (isInt(x) && x >= lo && x <= hi) pool[field] = x;
			else {
				valid = false;
				error(
					`starglitter.pool.${field}`,
					'pool-range',
					`${what} must be a whole number from ${lo} to ${hi}.`
				);
			}
		}
		if (valid) starglitter = { t, leftover, pools: eventPools(pool) };
	}

	/** Constellations: the copies to pull, or null once the error is reported. */
	const consCopies = (at: string, current: number, target: number): number | null => {
		if (!isInt(current) || current < NOT_OWNED || current > 6) {
			error(`${at}.current`, 'cons-range', 'Current constellation must be Not owned or C0–C6.');
			return null;
		}
		if (!isInt(target) || target < 0 || target > 6) {
			error(`${at}.target`, 'cons-range', 'Target constellation must be C0–C6.');
			return null;
		}
		if (target <= current) {
			error(
				`${at}.target`,
				'target-not-above-current',
				'The target must be above the current constellation.'
			);
			return null;
		}
		return target - current;
	};
	/** Refinements: the copies to pull, or null once the error is reported. */
	const refineCopies = (at: string, current: number, target: number): number | null => {
		if (!isInt(current) || current < 0 || current > MAX_WEAPON_COPIES) {
			error(`${at}.current`, 'refine-range', 'Current refinement must be None or R1–R5.');
			return null;
		}
		if (!isInt(target) || target < 1 || target > MAX_WEAPON_COPIES) {
			error(`${at}.target`, 'refine-range', 'Target refinement must be R1–R5.');
			return null;
		}
		if (target <= current) {
			error(
				`${at}.target`,
				'target-not-above-current',
				'The target must be above the current refinement.'
			);
			return null;
		}
		return target - current;
	};

	const objectives: NormObjective[] = [];
	const seen = new Set<string>();
	let firstWeapon = true;
	let firstChronicled = true;
	input.objectives.forEach((o, i) => {
		const path = `objectives.${i}`;
		if (!o.id || seen.has(o.id))
			error(`${path}.id`, 'objective-id', 'Each objective needs a unique id.');
		seen.add(o.id);
		if (o.kind === 'weapon') {
			const target = (t: WeaponTarget | undefined, sub: string): [number, number] | null => {
				if (!t) return [0, 0];
				const copies = refineCopies(`${path}.${sub}`, t.current, t.target);
				return copies === null ? null : [t.current, copies];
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
				start
			});
			return;
		}
		if (o.kind === 'chronicled') {
			let fp: 0 | 1 = 0;
			if (o.banner) {
				if (!firstChronicled) {
					warn(
						`${path}.banner`,
						'banner-not-live',
						'Only the first Chronicled objective can start with a Fate Point: getting its item, or a new wish, resets it.'
					);
				} else if (o.banner.fatePoints !== 0 && o.banner.fatePoints !== 1) {
					error(`${path}.banner.fatePoints`, 'fate-points', 'Fate Points must be 0 or 1.');
				} else fp = o.banner.fatePoints;
			}
			firstChronicled = false;
			if (o.path !== 'character' && o.path !== 'weapon') {
				error(
					`${path}.path`,
					'chronicled-path',
					'The Designated Item must be a character or a weapon.'
				);
				return;
			}
			const copies =
				o.path === 'character'
					? consCopies(path, o.current, o.target)
					: refineCopies(path, o.current, o.target);
			// Only Starglitter mode reads the pools, so only it reports them; a weapon path's misses
			// are weapons, so it reads only the 4★ characters.
			const pool: NormChronicledObjective['pool'] = { ...CHRONICLED_POOL.default };
			const fields = [
				['characters5', '5★'],
				['characters4', '4★']
			] as const;
			if (input.starglitter)
				for (const [field, what] of o.path === 'character' ? fields : fields.slice(1)) {
					const x = o.pool?.[field] ?? pool[field];
					const [lo, hi] = CHRONICLED_POOL.range[field];
					if (isInt(x) && x >= lo && x <= hi) pool[field] = x;
					else
						error(
							`${path}.pool.${field}`,
							'pool-range',
							`The wish's ${what} characters must be a whole number from ${lo} to ${hi}.`
						);
				}
			if (copies === null) return;
			objectives.push({
				kind: 'chronicled',
				id: o.id,
				path: o.path,
				name: o.name.trim() || `${o.path === 'character' ? 'Character' : 'Weapon'} ${i + 1}`,
				current: o.current,
				target: o.target,
				copies,
				fp,
				pool
			});
			return;
		}
		const { current, target } = o;
		const copies = consCopies(path, current, target);
		if (copies === null) return;
		const name = o.name.trim() || `Character ${i + 1}`;
		objectives.push({ kind: 'character', id: o.id, name, current, target, copies });
	});

	if (issues.some((x) => x.severity === 'error')) return { plan: null, issues };
	return {
		plan: {
			counter2Win,
			starglitter,
			start: {
				character: { pity: ch.pity, guaranteed: ch.guaranteed, counter: counter! },
				weapon: { pity: wp.pity, guaranteed: wp.guaranteed },
				chronicled: { pity: chronicledPity }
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
