// How much work a plan's 4★ targets take (PLAN.md §2.13), from its cards alone: cheap enough to check
// on every keystroke, before anything is built. It follows the DP's shape (targets.ts): slots of
// state, times pulls until next to nothing is still pulling, plus the convolutions between wishes.
import { FOUR_STAR, PITY, type PityBanner } from '../model/params';
import { fourStarShares } from './fourstar-shares';
import type { NormalizedPlan, NormObjective } from './normalize';

/** A DP with a target stops when less than this is still pulling. */
export const CUT = 1e-18;
/** Or at this many pulls on the wish. */
export const MAX_PULLS = 10_000;

/** Copies per pull, in the long run, of a 4★ with the whole of a wish's featured (or listed) share. */
const COPY_RATE: Record<PityBanner, number> = {
	character: 3 / 34.53,
	weapon: 5 / 42.19,
	chronicled: 4 / 61.4
};

/** Pulls to CUT for K copies at `rate` a pull, as if they came at random: a little more than it takes. */
function pullsToCut(K: number, rate: number): number {
	let mean = 40;
	for (; ; mean += 2) {
		let term = Math.exp(-mean);
		let sum = term;
		for (let k = 1; k < K; k++) sum += term *= mean / k;
		if (sum < CUT) return Math.min(MAX_PULLS, mean / rate);
	}
}

const fives = (o: NormObjective) =>
	o.kind === 'weapon'
		? o.a + o.b
		: o.kind === 'chronicled'
			? o.targets.reduce((n, x) => n + x.copies, 0)
			: o.copies;

/** The most work a plan's targets may take (`targetWork`): some 5–15 s on a desktop. */
export const MAX_WORK = 8e9;
/** The most a tracked 4★'s copy counts may take beside them; past it, it gets its average alone. */
export const MAX_COUNT_WORK = 5e9;
/** The most their averages may take, with every tracked 4★ followed to the plan's end. */
export const MAX_FLOW_WORK = 12e9;

/** What the DPs also record, for the tracked 4★s' copies. */
export interface Extras {
	/** 4★s by card, for the items' expected copies: the cards where any tracked item can come. */
	flows?: boolean;
	/** Count this item's copies up to `cap`. */
	watch?: { item: number; cap: number };
}

/** One convolution product, in DP slots. */
const PRODUCT = 0.15;
/** Working out what each event does to one copy state for one label, in DP slots. */
const EVENT = 1500;

/**
 * About how many DP slots the plan's targets take to work out, each about 1 ns (2 where they outgrow
 * the processor's cache), with what else the DPs record (`Extras`).
 */
export function targetWork(plan: NormalizedPlan, { flows, watch }: Extras = {}): number {
	const { objectives, goals, fourStars, pools } = plan;
	if (!goals.length) return 0;
	const wishes = [...new Set(objectives.map((o) => o.kind))];
	const cardsOf = (b: PityBanner) => objectives.flatMap((o, i) => (o.kind === b ? [i] : []));
	const share = (item: number, i: number) => {
		const f = fourStars[item];
		const { f: a, o: b } = fourStarShares(pools, objectives[i], f.type, f.roles[i]);
		return a + b;
	};
	const wishOf = (v: number) => objectives[goals[v].on].kind;
	/** Whether wish b gives target v copies before its card. */
	const gives = (b: PityBanner, v: number) =>
		cardsOf(b).some((i) => i < goals[v].on && share(goals[v].item, i) > 0);
	const imported = goals.map((_, v) => wishes.some((b) => b !== wishOf(v) && gives(b, v)));
	/** The labels wish b's rows can carry once the cards before i are done. */
	const labels = (b: PityBanner, i: number) =>
		goals.reduce(
			(n, g, v) =>
				g.on < i && (wishOf(v) === b ? imported[v] : gives(b, v)) ? n * (g.copies + 1) : n,
			1
		);

	let work = 0;
	const lengths = new Map<PityBanner, number>();
	for (const b of wishes) {
		const cards = cardsOf(b);
		const { hard, featured } = FOUR_STAR[b];
		let slots = 0;
		let events = 0;
		cards.forEach((i, j) => {
			const o = objectives[i];
			const own = goals.filter((g) => g.on === i);
			const live = goals.filter((g, v) => (wishOf(v) === b ? i <= g.on : i < g.on && gives(b, v)));
			// A target counted too has one count, not two: they move together.
			const copies = live.reduce(
				(n, g) => (g.item === watch?.item ? n : n * (g.copies + 1)),
				(watch?.cap ?? 0) + 1
			);
			const later = cards.slice(j + 1).some((x) => fives(objectives[x]) > 0);
			const states = b === 'character' ? 7 : b === 'weapon' ? 2 : 1;
			/** Outcome states the card can start in, when a target ended the one before it. */
			const starts = j > 0 && goals.some((g) => g.on === cards[j - 1]) ? states : j > 0 ? 3 : 1;
			const stages =
				fives(o) * (b === 'character' ? 2 * starts : b === 'weapon' ? 3 : 2) +
				(own.length ? (later ? states : 1) : 0);
			// Without a 4★ to follow from here on, the 4★ state is left out.
			const followed = fourStars.some(
				(_, item) =>
					(flows || item === watch?.item || live.some((g) => g.item === item)) &&
					cards.slice(j).some((x) => share(item, x) > 0)
			);
			const pity4 = followed ? (hard + 1) * (featured > 0 ? 2 : 1) : 1;
			const rows = stages * labels(b, i);
			slots += rows * copies * pity4 * PITY[b].hard;
			const lanes = own.reduce((n, g) => n * (imported[goals.indexOf(g)] ? g.copies + 1 : 1), 1);
			events += rows * copies * lanes;
		});
		// The longest target decides when the wish's DP stops; what else it holds adds its average.
		const each = goals
			.filter((_, v) => wishOf(v) === b)
			.map((g) => {
				const rate = COPY_RATE[b] * share(g.item, g.on) * (b === 'chronicled' ? 2 : 1);
				return { cut: pullsToCut(g.copies, rate), mean: g.copies / rate, on: g.on };
			});
		const five = cards.reduce((n, i) => n + fives(objectives[i]) * 100, 0);
		const longest = Math.max(0, ...each.map((x) => x.cut));
		const rest = [...new Set(each.map((x) => x.on))].reduce(
			(n, on) => n + Math.max(...each.filter((x) => x.on === on).map((x) => x.mean)),
			0
		);
		const pulls = Math.min(
			MAX_PULLS,
			each.length ? longest + (cards.length > 1 ? rest + five : 0) : 2 * five
		);
		lengths.set(b, pulls);
		work += slots * pulls + events * EVENT;
	}

	// Each curve of a card convolves its wish's pulls with the others' before it, label by label.
	const first = goals[0].on;
	const pairs = new Set<string>();
	/** Two copy counts convolve by every pair of them that stays under the cap. */
	const products = PRODUCT * (watch ? ((watch.cap + 1) * (watch.cap + 2)) / 2 : 1);
	objectives.forEach((o, i) => {
		if (i < first) return;
		const others = wishes.flatMap((b) => {
			const before = cardsOf(b).filter((x) => x < i);
			return b === o.kind || !before.length ? [] : [{ b, at: before.at(-1)! }];
		});
		if (!others.length) return;
		const own = goals.filter((g) => g.on === i);
		const curves = fives(o) + own.reduce((n, g) => n + g.copies, 1);
		const mine = labels(o.kind, i + 1);
		const before = others.reduce((n, x) => n + lengths.get(x.b)!, 0);
		work += curves * mine * before * lengths.get(o.kind)! * products;
		if (others.length === 2) {
			const [p, q] = others;
			const key = `${p.at}|${q.at}`;
			if (pairs.has(key)) return;
			pairs.add(key);
			work +=
				labels(p.b, i + 1) * labels(q.b, i + 1) * lengths.get(p.b)! * lengths.get(q.b)! * products;
		}
	});
	return work;
}
