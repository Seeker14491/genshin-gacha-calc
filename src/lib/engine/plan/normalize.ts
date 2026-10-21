// Validation → canonical plan, plus user-facing issues.
import type { Counter } from '../model/character';
import { COUNTER2_WIN_RANGE, DEFAULT_COUNTER2_WIN, MAX_PITY_INPUT } from '../model/params';
import { NOT_OWNED, type Issue, type PlanInput } from './types';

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

export type NormObjective = NormCharacterObjective;

export interface NormalizedPlan {
	counter2Win: number;
	start: {
		character: { pity: number; guaranteed: boolean; counter: Counter | 'unknown' };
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
	if (typeof counter2Win !== 'number' || !(counter2Win >= w2Min && counter2Win <= w2Max)) {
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
	if (ch.counter !== 'unknown' && !(isInt(ch.counter) && ch.counter >= 0 && ch.counter <= 3)) {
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

	const objectives: NormObjective[] = [];
	const seen = new Set<string>();
	input.objectives.forEach((o, i) => {
		const path = `objectives.${i}`;
		if (!o.id || seen.has(o.id))
			error(`${path}.id`, 'objective-id', 'Each objective needs a unique id.');
		seen.add(o.id);
		if (o.kind === 'weapon') {
			error(path, 'weapon-unsupported', 'Weapon objectives are not supported yet.');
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
			start: {
				character: { pity: ch.pity, guaranteed: ch.guaranteed, counter: ch.counter },
				weapon: { pity: wp.pity, guaranteed: wp.guaranteed }
			},
			objectives
		},
		issues
	};
}
