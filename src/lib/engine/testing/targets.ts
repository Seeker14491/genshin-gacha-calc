// Plans with 4★ targets shared by the engine tests and the simulator's (PLAN.md §6.11).
import type {
	FourStarRole,
	FourStarTrack,
	FourStarType,
	Objective,
	PlanInput
} from '../plan/types';

/** Only the card's 4★ targets are wanted. */
export const OFF = { fiveStar: false } as const;

export const character = (id: string, target: number, more: object = {}): Objective => ({
	kind: 'character',
	id,
	name: id,
	current: -1,
	target,
	...more
});

export const weapon = (id: string, a: number, b = 0, more: object = {}): Objective => ({
	kind: 'weapon',
	id,
	primary: { name: `${id}A`, current: 0, target: a },
	...(b && { secondary: { name: `${id}B`, current: 0, target: b } }),
	...more
});

/** A Chronicled card wanting `copies` of each target, on a wish of 5 characters and 4 4★s a type. */
export const chronicled = (
	id: string,
	path: 'character' | 'weapon',
	copies: number[],
	more: object = {}
): Objective => ({
	kind: 'chronicled',
	id,
	path,
	targets: copies.map((n, j) => ({
		name: `${id}${j}`,
		current: path === 'character' ? -1 : 0,
		target: path === 'character' ? n - 1 : n
	})),
	pool: { characters5: 5, weapons5: 5, characters4: 4, weapons4: 4 },
	...more
});

/** A 4★ wanted `copies` times on card `on`, featured there and in the default roles elsewhere, but for `roles`. */
export const wanted = (
	id: string,
	type: FourStarType,
	on: string,
	copies: number,
	roles: Record<string, FourStarRole> = {}
): FourStarTrack => ({
	id,
	type,
	roles: { [on]: 'featured', ...roles },
	goal: {
		on,
		current: type === 'character' ? -1 : 0,
		target: type === 'character' ? copies - 1 : copies
	}
});

export interface TargetStart {
	cp?: number;
	cg?: boolean;
	c?: 0 | 1 | 2 | 3 | 'unknown';
	wp?: number;
	wg?: boolean;
	rp?: number;
	/** Every wish's 4★ pity and guarantee; left out, Unknown. */
	four?: [number, boolean];
}

export function targetInput(
	objectives: Objective[],
	fourStars: FourStarTrack[],
	s: TargetStart = {}
): PlanInput {
	const four = s.four && { fourStar: { pity: s.four[0], guaranteed: s.four[1] } };
	return {
		start: {
			character: { pity: s.cp ?? 0, guaranteed: s.cg ?? false, counter: s.c ?? 1, ...four },
			weapon: { pity: s.wp ?? 0, guaranteed: s.wg ?? false, ...four },
			chronicled: { pity: s.rp ?? 0, ...(s.four && { fourStar: { pity: s.four[0] } }) }
		},
		objectives,
		fourStars
	};
}
