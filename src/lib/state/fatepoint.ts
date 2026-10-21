// The Fate Point timing control (PLAN.md §2.4, §4.2): "Give up the Fate Point toward A: Never · Now ·
// If no 5★ by pity [k]", or on a new banner "Chart B, switch to A: …". This maps the engine's
// candidate options onto those three rows.
//
// Framing: with a Fate Point, the held chart is fixed. Without one, the row "Never" holds chart F,
// "Now" charts the other weapon from the start, and "k" holds F and switches at pity k. F is the
// player's explicit hold, else the hold of the recommended option. Keeping F fixed stops the labels
// flipping when the player picks "Now".
import type {
	FatePointChoice,
	Prob,
	StrategyOption,
	WeaponSlot,
	WeaponStrategyResult
} from '#lib/engine/index.js';

export type RowKind = 'never' | 'now' | 'k';

export interface FatePointView {
	fatePoint: boolean;
	/** Chart held by "Never" and before a timed switch. */
	hold: WeaponSlot;
	/** Option indices behind each row; `k` is the best option at `kValue`, −1 without a k row. */
	index: Record<RowKind, number>;
	prob: Record<RowKind, Prob | null>;
	kValue: number;
	kMin: number;
	kMax: number;
	selected: RowKind | null;
	/** null when the recommended option is outside this framing (described in words instead). */
	recommended: RowKind | null;
	explicit: boolean;
}

const other = (s: WeaponSlot): WeaponSlot => (s === 'primary' ? 'secondary' : 'primary');

/** Highest P at the budget among `indices`; earliest on ties (the engine's preference order). */
function best(options: StrategyOption[], indices: number[]): number {
	let top = -1;
	for (const i of indices) {
		const p = options[i].atBudget?.p ?? -Infinity;
		const t = top < 0 ? -Infinity : (options[top].atBudget?.p ?? -Infinity);
		if (top < 0 || p > t + 1e-6) top = i;
	}
	return top;
}

/**
 * k shown when neither the selection nor the recommendation is timed: soft pity starts after pull
 * 62. (The best timed option is then usually the earliest k, which only restates "Now".)
 */
const DEFAULT_K = 62;

export function fatePointView(
	info: WeaponStrategyResult,
	choice: FatePointChoice | null,
	kDraft: number | null = null
): FatePointView {
	const { options, startPity: p0 } = info;
	const all = options.map((_, i) => i);
	const sel = options[info.selected];
	const hold: WeaponSlot = info.fatePoint
		? options[0].hold
		: (choice?.hold ?? (choice ? sel.hold : options[info.recommended].hold));

	const isNever = (i: number) => options[i].to === null && options[i].hold === hold;
	const isNow = info.fatePoint
		? (i: number) => options[i].switchAt === p0
		: (i: number) => options[i].to === null && options[i].hold === other(hold);
	const isTimed = (i: number) =>
		options[i].hold === hold && options[i].switchAt !== null && options[i].switchAt! > p0;

	// From weapon pity 76 the first interval is one pull, so there is no timed switch.
	const timed = all.filter(isTimed);
	const ks = timed.map((i) => options[i].switchAt!);
	const kMin = timed.length ? Math.min(...ks) : p0;
	const kMax = timed.length ? Math.max(...ks) : p0;
	const clampK = (k: number) => Math.min(kMax, Math.max(kMin, Math.round(k)));
	let kValue: number;
	if (!timed.length) kValue = p0;
	else if (kDraft !== null) kValue = clampK(kDraft);
	else if (isTimed(info.selected)) kValue = sel.switchAt!;
	else if (isTimed(info.recommended)) kValue = options[info.recommended].switchAt!;
	else kValue = clampK(DEFAULT_K);

	const atK = timed.filter(
		(i) => options[i].switchAt === kValue && (!choice?.to || options[i].to === choice.to)
	);
	const index: Record<RowKind, number> = {
		never: all.find(isNever)!,
		now: best(options, all.filter(isNow)),
		k: timed.length
			? best(options, atK.length ? atK : timed.filter((i) => options[i].switchAt === kValue))
			: -1
	};
	if (info.fatePoint && info.now >= 0 && isNow(info.now)) index.now = info.now;

	const kindOf = (i: number): RowKind | null =>
		isNever(i) ? 'never' : isNow(i) ? 'now' : isTimed(i) ? 'k' : null;
	return {
		fatePoint: info.fatePoint,
		hold,
		index,
		prob: {
			never: options[index.never].atBudget,
			now: options[index.now].atBudget,
			k: index.k >= 0 ? options[index.k].atBudget : null
		},
		kValue,
		kMin,
		kMax,
		selected: kindOf(info.selected),
		recommended: kindOf(info.recommended),
		explicit: info.source === 'explicit'
	};
}

/** The stored choice for a row (the switch target is left to the engine: the better at the budget). */
export function choiceFor(view: FatePointView, kind: RowKind, k = view.kValue): FatePointChoice {
	const switchAt = kind === 'k' ? k : kind;
	return view.fatePoint ? { switchAt } : { switchAt, hold: view.hold };
}

/** One option in words, e.g. "Keep the Fate Point toward A; if no 5★ by pity 62, chart B". */
export function describeOption(
	o: StrategyOption,
	info: WeaponStrategyResult,
	names: Record<WeaponSlot, string>
): string {
	const to = o.to && (o.to === o.hold ? `re-chart ${names[o.to]}` : `chart ${names[o.to]}`);
	if (info.fatePoint) {
		if (o.to === null) return `Keep the Fate Point toward ${names[o.hold]}`;
		if (o.switchAt === info.startPity) return `Give up the Fate Point now and ${to}`;
		return `Keep the Fate Point toward ${names[o.hold]}; if no 5★ by pity ${o.switchAt}, give it up and ${to}`;
	}
	if (o.to === null) return `Chart ${names[o.hold]} and keep it`;
	return `Chart ${names[o.hold]}; if no 5★ by pity ${o.switchAt}, ${to}`;
}
