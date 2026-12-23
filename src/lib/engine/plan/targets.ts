// Plans with 4★ targets (PLAN.md §1.9, §2.13).
//
// The composer (compose.ts) splits timing from outcomes, since every objective ends on a 5★. A card
// with a 4★ target ends on a 4★, at any 5★ pity, so here each wish gets a pull-by-pull DP over its own
// pulls, through all its cards. A path is in a row (card, label, stage), at a 5★ pity, a 4★ pity and
// guarantee, and a count of copies per 4★ followed:
// - The stage is how far the card's 5★s are: a node of its outcome chain, then, while the card's
//   targets still need copies, the outcome state later cards start from (`Stage`).
// - The label is what other wishes need to know, or have to have given (`Label`).
//
// Copies cross wishes. Say target v is on wish w. Every other wish b gives it some copies e before
// v's card, which is part of what b's DP counts and, once v's card has come, part of the label of b's
// rows. On w, ζ = Σ e copies (capped at the target) come on top of its own. The DP on w doesn't know
// ζ, so it answers for every ζ at once: v's card is the same process whatever ζ is, until the pull
// that completes it. That pull hands a path over to the next card once for each ζ it completes,
// labelled with it, and the path itself goes on for the smaller ζ.
//
// Given the labels the wishes are independent, so a milestone's pulls are the sum, over the labels
// that agree (ζ = Σ e for each target), of its wish's own pulls ∗ every other wish's pulls before the
// card (`Combined`).
//
// A target is never guaranteed: a DP with one stops once less than `CUT` of its paths is still
// pulling, or at `MAX_PULLS`, and what is left goes to each milestone it was short of (`miss`), so
// 1 − P needs no subtraction.
//
// "In pulls after" a milestone (PLAN.md §2.12) runs the same DPs with the clock stopped until its card
// is done (`origin`): paths wait where they enter a later card, and all start from there together.
import { DistAccumulator, trim, type Dist } from '../dist/pmf';
import { Lru } from '../lru';
import {
	characterOutcomes,
	radianceRates,
	type CharState,
	type Counter,
	type RadianceRates
} from '../model/character';
import { FOUR_STAR, PITY, type PityBanner } from '../model/params';
import { firstIntervalMax, intervalMax, rate } from '../model/pity';
import { rate4 } from '../model/starglitter';
import { weaponOutcomes } from '../model/weapon';
import { convolve2, trimGrid, type Grid } from './copycount';
import { fourStarShares } from './fourstar-shares';
import { fourStarStartState } from './fourstar-start';
import {
	initialCarries,
	objectiveKernel,
	objectiveSpecKey,
	type Carry,
	type ModelSettings
} from './kernels';
import { curveCount, type NormalizedPlan, type NormObjective } from './normalize';
import { convolveSliced, spend } from './slice';
import { CUT, MAX_PULLS, type Extras } from './targetsize';

// -- The plan as cards and targets --------------------------------------------------------------------

/** A card: an objective's 5★ part, its targets, or both. */
export interface TargetCard {
	o: NormObjective;
	/** Its objective's index in the plan (a card cut at a milestone gives two). */
	i: number;
	five: boolean;
	/** The card needs `need` copies of target v's 4★. */
	goals: { v: number; need: number }[];
}

/** A 4★ target, or an item only counted (`watch`). */
interface Followed {
	/** Index in the plan's `fourStars`. */
	item: number;
	wish: PityBanner;
	/** Copies counted up to. */
	cap: number;
	/** The first and last card that needs it (two only when a card is cut at one of its copies). */
	first: number;
	last: number;
}

export interface TargetPlan {
	plan: NormalizedPlan;
	cards: TargetCard[];
	vars: Followed[];
	/** Pulls count from the completion of this card; −1 from the plan's start. */
	origin: number;
}

export function targetPlan(plan: NormalizedPlan): TargetPlan {
	return {
		plan,
		cards: plan.objectives.map((o, i) => ({
			o,
			i,
			five: o.fiveStar !== false,
			goals: plan.goals.flatMap((g, v) => (g.on === i ? [{ v, need: g.copies }] : []))
		})),
		vars: plan.goals.map((g) => ({
			item: g.item,
			wish: plan.objectives[g.on].kind,
			cap: g.copies,
			first: g.on,
			last: g.on
		})),
		origin: -1
	};
}

/** Per target: on its own wish ζ, the copies from other wishes; on another, e, the copies it gave.
 * −1 until known. */
type Label = readonly number[];

// -- A card's 5★ part --------------------------------------------------------------------------------

/**
 * Where a path is on its card: a node of the 5★ part's chain, or past it (`after`), in the outcome
 * state κ. κ is the guarantee and Radiance counter on the character banner, the guarantee on the
 * weapon banner and nothing on the Chronicled Wish; `ANY` when no later card on the wish reads it.
 */
type Stage = { chain: string } | { after: string };
const ANY = '*';

/** What a 5★ does at a node: moves on, ends the 5★ part in state κ, or reaches curves on the way. */
interface FiveStep {
	move: { to: string; p: number }[];
	end: { kappa: string; p: number }[];
	curves: { m: number; p: number }[];
	/** P(curve m is still ahead), by curve (`curveCount`). */
	ahead: number[];
}

const charKey = (s: CharState) => `${+s.guaranteed}.${s.counter}`;
const charState = (k: string): CharState => ({
	guaranteed: k[0] === '1',
	counter: Number(k[2]) as Counter
});

function carryOf(b: PityBanner, kappa: string): Carry {
	const char = b === 'character' && kappa !== ANY ? charState(kappa) : null;
	return {
		char: { pity: 0, guaranteed: char?.guaranteed ?? false, counter: char?.counter ?? 1 },
		weapon: { pity: 0, guaranteed: b === 'weapon' && kappa === '1' },
		chron: { pity: 0 }
	};
}

const kappaOf = (b: PityBanner, c: Carry): string =>
	b === 'character' ? charKey(c.char) : b === 'weapon' ? `${+c.weapon.guaranteed}` : '0';

/** The outcome state after a 5★ once the card's own are done: nothing is charted or designated. */
function afterFive(
	b: PityBanner,
	kappa: string,
	rates: RadianceRates
): { kappa: string; p: number }[] {
	if (kappa === ANY || b === 'chronicled') return [{ kappa, p: 1 }];
	const out = new Map<string, number>();
	const add = (k: string, p: number) => out.set(k, (out.get(k) ?? 0) + p);
	if (b === 'character')
		for (const x of characterOutcomes(charState(kappa), rates)) add(charKey(x.next), x.p);
	else
		for (const x of weaponOutcomes({ fp: 0, chart: 'A' }, kappa === '1'))
			add(x.item === 'S' ? '1' : '0', x.p);
	return [...out].map(([k, p]) => ({ kappa: k, p }));
}

/**
 * The chain of a card's 5★ part. From a mix of start states, or on the weapon and Chronicled wishes, a
 * node is the 5★s so far x and a step is the kernel's hazard: P(this 5★ does it | the part still
 * runs). On the character banner a card entered in several states shares its nodes instead: (copies,
 * guarantee, counter).
 */
class FiveChain {
	private steps = new Map<string, FiveStep>();
	private hazards = new Map<string, FiveStep[]>();
	private readonly count: number;

	constructor(
		private readonly b: PityBanner,
		private readonly o: NormObjective,
		private readonly model: ModelSettings,
		private readonly rates: RadianceRates,
		private readonly start: { carry: Carry; weight: number }[]
	) {
		this.count = curveCount(o);
	}

	entry(kappa: string | null): string {
		if (kappa === null) return 'mix|0';
		if (this.o.kind === 'character') return `0|${kappa}`;
		return `${kappa}|0`;
	}

	step(node: string): FiveStep {
		let s = this.steps.get(node);
		if (!s) this.steps.set(node, (s = this.make(node)));
		return s;
	}

	private make(node: string): FiveStep {
		const [a, b] = node.split('|');
		if (a === 'mix' || this.o.kind !== 'character') {
			let h = this.hazards.get(a);
			if (!h)
				this.hazards.set(
					a,
					(h = this.hazard(
						a,
						a === 'mix' ? this.start : [{ carry: carryOf(this.b, a), weight: 1 }]
					))
				);
			return h[Number(b)];
		}
		const k = Number(a);
		const out: FiveStep = {
			move: [],
			end: [],
			curves: [],
			ahead: Array.from({ length: this.count }, (_, m) => +(m >= k))
		};
		for (const x of characterOutcomes(charState(b), this.rates)) {
			const next = charKey(x.next);
			if (!x.featured) out.move.push({ to: `${k}|${next}`, p: x.p });
			else {
				out.curves.push({ m: k, p: x.p });
				if (k + 1 === this.o.copies) out.end.push({ kappa: next, p: x.p });
				else out.move.push({ to: `${k + 1}|${next}`, p: x.p });
			}
		}
		return out;
	}

	private hazard(name: string, mix: { carry: Carry; weight: number }[]): FiveStep[] {
		const kernels = mix.map((x) => ({
			k: objectiveKernel(this.o, x.carry, this.model),
			w: x.weight
		}));
		const nMax = Math.max(...kernels.map((x) => x.k.nMax));
		const sum = (of: (k: (typeof kernels)[number]['k']) => Float64Array | undefined, n: number) =>
			kernels.reduce((s, x) => s + x.w * (of(x.k)?.[n] ?? 0), 0);
		const ends = new Map<string, number[]>();
		for (const { k, w } of kernels)
			for (const e of k.ends) {
				const kappa = kappaOf(this.b, e.carry);
				let by = ends.get(kappa);
				if (!by) ends.set(kappa, (by = Array<number>(nMax).fill(0)));
				e.byN.forEach((x, n) => (by[n] += w * x));
			}
		// P(more than x 5★s), and P(milestone m comes after the x-th), summed from the tail.
		const still = new Float64Array(nMax + 1);
		for (let x = nMax - 1; x >= 0; x--)
			still[x] = still[x + 1] + [...ends.values()].reduce((s, by) => s + by[x], 0);
		const curves = Array.from({ length: this.count }, (_, m) => m);
		const ahead = Array.from({ length: this.count }, () => new Float64Array(nMax + 1));
		ahead.forEach((a, m) => {
			for (let x = nMax - 1; x >= 0; x--) a[x] = a[x + 1] + sum((k) => k.milestone[m], x);
		});
		return Array.from({ length: nMax }, (_, x) => {
			const of = (p: number) => (still[x] > 0 ? p / still[x] : 0);
			const go = of(still[x + 1]);
			return {
				move: go > 0 ? [{ to: `${name}|${x + 1}`, p: go }] : [],
				end: [...ends].flatMap(([kappa, by]) => (by[x] > 0 ? [{ kappa, p: of(by[x]) }] : [])),
				curves: curves.flatMap((m) => {
					const p = of(sum((k) => k.milestone[m], x));
					return p > 0 ? [{ m, p }] : [];
				}),
				ahead: ahead.map((a) => of(a[x]))
			};
		});
	}
}

// -- One wish -------------------------------------------------------------------------------------------

/** Pulls to something on one wish, in its own pulls. */
export interface Law {
	d: Dist;
	/** The chance the DP stopped short of it on its card. */
	miss: number;
	/** The most pulls it can take: finite only where the support is known exactly (`exactEnds`). */
	to: number;
}

type ByLabel<T> = Map<string, { label: Label; v: T }>;

/** One wish's cards, by position on it. */
interface WishCard {
	/** Its index among the plan's cards. */
	i: number;
	/** Completions, by label with what this wish gave the targets passed by then. */
	done: ByLabel<Law>;
	/** The 5★ part's curves (`curveCount`), by the label it was entered with. */
	curves: ByLabel<Law[]>;
	/** Per goal on the card: the card started with at least n = 0 … cap of its copies from here. */
	copies: ByLabel<Law[]>[];
	/**
	 * How its parts finish, by label with ζ. With a 5★ part: the targets first, then the 5★s; the 5★s
	 * first, then the targets. Without: with two targets the order they finish in, and with more, at
	 * least 1, 2, … of them.
	 */
	parts: ByLabel<Law[]>;
	/** The mass left on the card when the DP stopped, by label with ζ. */
	left: ByLabel<number>;
	/** With `flows`: a featured and an off-banner 4★ on each pull, by label with ζ. */
	flows: ByLabel<[Dist, Dist]>;
	/** With `watch`: a pull on the card with c copies after it, and one that gives copy c + 1. */
	held: ByLabel<Grid>;
	gains: ByLabel<Grid>;
	/** With `watch`: completions by copies. */
	doneWith: ByLabel<Grid>;
}

interface WishRun {
	b: PityBanner;
	cards: WishCard[];
	/** It stopped at MAX_PULLS with more than CUT still pulling. */
	capped: boolean;
}

interface Move {
	row: number;
	c: number;
	w: number;
}

/** What an event does to a path: where it goes, and what it adds to which record. */
interface Effect {
	to: Move[];
	recs: { id: number; w: number }[];
}

const none = (): Effect => ({ to: [], recs: [] });

interface CopyState {
	/** A pull with neither a 5★ nor a 4★ (records only), a 5★, a featured and an off-banner 4★. */
	stay: Effect;
	five: Effect;
	f: Effect;
	o: Effect;
	/** Records it is short of when the DP stops. */
	short: { id: number; w: number }[];
}

interface Row {
	j: number;
	label: Label;
	stage: Stage;
	/** The counts of the items followed, in `live` order, that paths can hold here. */
	vecs: number[][];
	index: Map<string, number>;
	at: CopyState[];
}

/** Work a DP takes per pull, at most, in state slots: what the size limit counts. */
export interface WishSize {
	rows: number;
	slots: number;
}

/** Everything about one wish that its DP reads: rows and what each event does, before any pull. */
class WishProgram {
	readonly rows: Row[] = [];
	readonly recs: string[] = [];
	readonly js: number[];
	/** Per position: whether paths carry their 4★ pity and guarantee. */
	readonly four: boolean[];
	private readonly live: number[][];
	private readonly items: { item: number; cap: number }[];
	private readonly rowIds = new Map<string, number>();
	private readonly recIds = new Map<string, number>();
	private readonly todo: [number, number][] = [];
	private readonly landings = new Map<string, Effect>();
	private readonly chains: (FiveChain | null)[];
	private readonly rates: RadianceRates;
	private readonly watch: number;
	readonly first: { effect: Effect; w: number }[];

	constructor(
		private readonly t: TargetPlan,
		readonly b: PityBanner,
		model: ModelSettings,
		private readonly extras: Extras
	) {
		const { cards, vars, plan } = t;
		this.js = cards.flatMap((c, i) => (c.o.kind === b ? [i] : []));
		this.items = vars.map(({ item, cap }) => ({ item, cap }));
		this.watch = extras.watch ? vars.length : -1;
		if (extras.watch) this.items.push(extras.watch);
		this.live = this.js.map((i) =>
			this.items.flatMap((_, v) => (v === this.watch || this.counts(v, i) ? [v] : []))
		);
		const wanted = this.js.map((i, j) =>
			extras.flows && plan.fourStars.some((_, item) => this.any(this.share(item, i)))
				? true
				: this.live[j].some((v) => this.any(this.share(this.items[v].item, i)))
		);
		this.four = wanted.map((_, j) => wanted.slice(j).includes(true));
		this.rates = radianceRates(model.counter2Win);
		const carries =
			b === 'character'
				? initialCarries(plan)
				: [{ carry: initialCarries(plan)[0].carry, weight: 1 }];
		this.chains = this.js.map((i) =>
			cards[i].five ? new FiveChain(b, cards[i].o, model, this.rates, carries) : null
		);
		const label = vars.map(() => -1);
		const vec = this.live[0].map(() => 0);
		// The first card's 5★ part starts from the mix of counters; without one, each goes its way.
		this.first = this.chains[0]
			? [{ effect: this.land(0, label, null, vec), w: 1 }]
			: carries.map(({ carry, weight }) => ({
					effect: this.land(0, label, kappaOf(b, carry), vec),
					w: weight
				}));
		for (let x = this.todo.pop(); x; x = this.todo.pop()) this.explore(...x);
	}

	private any = (s: { f: number; o: number }) => s.f > 0 || s.o > 0;

	/** An item's shares on card i. */
	private share(item: number, i: number) {
		const { plan, cards } = this.t;
		const f = plan.fourStars[item];
		return fourStarShares(plan.pools, cards[i].o, f.type, f.roles[cards[i].i]);
	}

	/** Whether card i of this wish still counts copies for target v. */
	private counts(v: number, i: number): boolean {
		const { wish, first, last, item } = this.t.vars[v];
		if (wish === this.b) return i <= last;
		return i < first && this.js.some((x) => x < first && this.any(this.share(item, x)));
	}

	/** Whether another wish can give target v copies before its card. */
	private imported(v: number): boolean {
		const { first, item } = this.t.vars[v];
		return this.t.cards.some(
			(c, i) => i < first && c.o.kind !== this.b && this.any(this.share(item, i))
		);
	}

	rec(...parts: (string | number | Label)[]): number {
		const key = parts.join('|');
		let id = this.recIds.get(key);
		if (id === undefined) {
			this.recIds.set(key, (id = this.recs.length));
			this.recs.push(key);
		}
		return id;
	}

	/** Slots per 5★ pity: 4★ states × copy states. */
	width(r: Row): number {
		const { hard, featured } = FOUR_STAR[this.b];
		return r.vecs.length * (this.four[r.j] ? (hard + 1) * (featured > 0 ? 2 : 1) : 1);
	}

	private move(j: number, label: Label, stage: Stage, vec: number[], w: number): Move {
		const key = `${j}|${label}|${'chain' in stage ? `c${stage.chain}` : `a${stage.after}`}`;
		let row = this.rowIds.get(key);
		if (row === undefined) {
			this.rowIds.set(key, (row = this.rows.length));
			this.rows.push({ j, label, stage, vecs: [], index: new Map(), at: [] });
		}
		const r = this.rows[row];
		const at = vec.join();
		let c = r.index.get(at);
		if (c === undefined) {
			r.index.set(at, (c = r.vecs.length));
			r.vecs.push(vec);
			this.todo.push([row, c]);
		}
		return { row, c, w };
	}

	private has = (j: number, vec: number[], v: number) => vec[this.live[j].indexOf(v)];

	/** The label with each ζ the card's targets may get from other wishes. */
	private lanes(j: number, label: Label): Label[] {
		let out: Label[] = [label];
		for (const { v } of this.t.cards[this.js[j]].goals) {
			if (label[v] >= 0) continue;
			const top = this.imported(v) ? this.items[v].cap : 0;
			out = out.flatMap((l) =>
				Array.from({ length: top + 1 }, (_, z) => l.map((x, y) => (y === v ? z : x)))
			);
		}
		return out;
	}

	/** Which of the card's targets have their copies, given ζ. */
	private met(j: number, vec: number[], lane: Label): boolean[] {
		return this.t.cards[this.js[j]].goals.map(
			({ v, need }) => this.has(j, vec, v) + lane[v] >= need
		);
	}

	/** Whether a later card on the wish reads the outcome state after card j. */
	private reads = (j: number) => this.js.some((i, k) => k > j && this.t.cards[i].five);

	/** The records of targets coming to be met on card j, from `was` to `now`. */
	private partRecs(
		j: number,
		lane: Label,
		was: boolean[],
		now: boolean[],
		w: number
	): Effect['recs'] {
		const card = this.t.cards[this.js[j]];
		const n = (xs: boolean[]) => xs.filter(Boolean).length;
		const at = (k: number) => ({ id: this.rec('P', j, lane, k), w });
		if (card.five) return n(now) === now.length && n(was) < now.length ? [at(0)] : [];
		if (now.length === 2)
			return now.flatMap((x, t) =>
				x && !was[t] ? [at(was[1 - t] || (now[1 - t] && t === 1) ? (t === 0 ? 3 : 1) : 2 * t)] : []
			);
		return Array.from({ length: now.length - 1 }, (_, k) => k)
			.filter((k) => n(was) <= k && n(now) > k)
			.map(at);
	}

	/**
	 * The records of a card's parts that a path stuck on it is short of (`WishCard.parts`): both
	 * firsts while neither part is finished, or the `then` of the one that is.
	 */
	private waiting(card: TargetCard, past: boolean, met: boolean[]): number[] {
		if (!card.goals.length) return [];
		const n = met.filter(Boolean).length;
		if (card.five) return past ? [3] : n === met.length ? [1] : [0, 2];
		if (met.length === 2) return n === 0 ? [0, 2] : [met[0] ? 1 : 3];
		return Array.from({ length: met.length - 1 }, (_, k) => k).filter((k) => k >= n);
	}

	/** Card j is done in lane `lane`, outcome state `kappa` and copies `vec`: on to the next. */
	private complete(j: number, lane: Label, kappa: string, vec: number[]): Effect {
		const next = this.live[j + 1] ?? [];
		const label = lane.map((x, v) =>
			this.live[j].includes(v) && !next.includes(v) && this.t.vars[v].wish !== this.b
				? this.has(j, vec, v)
				: x
		);
		const recs = [{ id: this.rec('D', j, label), w: 1 }];
		if (this.watch >= 0)
			recs.push({ id: this.rec('E', j, label, this.has(j, vec, this.watch)), w: 1 });
		if (j + 1 === this.js.length) return { to: [], recs };
		const on = this.land(
			j + 1,
			label,
			kappa,
			next.map((v) => (this.live[j].includes(v) ? this.has(j, vec, v) : 0))
		);
		return { to: on.to, recs: [...recs, ...on.recs] };
	}

	/** A path enters card j: `kappa` null for the plan's start. */
	private land(j: number, label: Label, kappa: string | null, vec: number[]): Effect {
		const key = `${j}|${label}|${kappa}|${vec}`;
		const hit = this.landings.get(key);
		if (hit) return hit;
		const card = this.t.cards[this.js[j]];
		const out = none();
		card.goals.forEach(({ v }, g) => {
			for (let n = 0; n <= this.has(j, vec, v); n++)
				out.recs.push({ id: this.rec('U', j, g, label, n), w: 1 });
		});
		const lanes = card.goals.length ? this.lanes(j, label) : [label];
		const fresh = card.goals.map(() => false);
		const met = lanes.map((l) => this.met(j, vec, l));
		if (card.goals.length)
			lanes.forEach((l, k) => out.recs.push(...this.partRecs(j, l, fresh, met[k], 1)));
		if (card.five) {
			out.to.push(this.move(j, label, { chain: this.chains[j]!.entry(kappa) }, vec, 1));
		} else {
			const state = this.reads(j) ? kappa! : ANY;
			lanes.forEach((l, k) => {
				if (met[k].every(Boolean)) this.into(out, this.complete(j, l, state, vec), 1);
			});
			if (met.some((m) => !m.every(Boolean)))
				out.to.push(this.move(j, label, { after: state }, vec, 1));
		}
		this.landings.set(key, out);
		return out;
	}

	private into(e: Effect, x: Effect, w: number) {
		for (const m of x.to) e.to.push({ ...m, w: m.w * w });
		for (const r of x.recs) e.recs.push({ id: r.id, w: r.w * w });
	}

	/** Works out what each event does to paths in row `row` with copies number `c`. */
	private explore(row: number, c: number): void {
		const r = this.rows[row];
		const { j, label, stage } = r;
		const card = this.t.cards[this.js[j]];
		const vec = r.vecs[c];
		const lanes = card.goals.length ? this.lanes(j, label) : [label];
		const met = lanes.map((l) => this.met(j, vec, l));
		const all = met.map((m) => m.every(Boolean));
		const past = 'after' in stage;
		/** Lanes whose card this path is still on. */
		const on = lanes.filter((_, k) => !past || !all[k]);
		const s: CopyState = { stay: none(), five: none(), f: none(), o: none(), short: [] };

		// A 5★.
		if (past)
			for (const x of afterFive(this.b, stage.after, this.rates))
				s.five.to.push(this.move(j, label, { after: x.kappa }, vec, x.p));
		else {
			const step = this.chains[j]!.step(stage.chain);
			for (const x of step.move) s.five.to.push(this.move(j, label, { chain: x.to }, vec, x.p));
			for (const x of step.curves) s.five.recs.push({ id: this.rec('M', j, label, x.m), w: x.p });
			const ends = new Map<string, number>();
			for (const x of step.end) {
				const state = this.reads(j) ? x.kappa : ANY;
				ends.set(state, (ends.get(state) ?? 0) + x.p);
			}
			for (const [state, p] of ends) {
				lanes.forEach((l, k) => {
					if (all[k]) this.into(s.five, this.complete(j, l, state, vec), p);
					if (card.goals.length)
						s.five.recs.push({ id: this.rec('P', j, l, all[k] ? 1 : 2), w: p });
				});
				if (!all.every(Boolean)) s.five.to.push(this.move(j, label, { after: state }, vec, p));
			}
			step.ahead.forEach((p, m) => {
				if (p > 0) s.short.push({ id: this.rec('M', j, label, m), w: p });
			});
		}

		// A 4★, featured or off-banner: each item followed that it can be, or none of them.
		for (const kind of ['f', 'o'] as const) {
			const e = s[kind];
			const items = new Map<number, number>();
			for (const v of this.live[j]) {
				const p = this.share(this.items[v].item, this.js[j])[kind];
				if (p > 0) items.set(this.items[v].item, p);
			}
			let rest = 1;
			for (const [item, p] of items) {
				rest -= p;
				const got = vec.map((x, k) => {
					const f = this.items[this.live[j][k]];
					return f.item === item ? Math.min(x + 1, f.cap) : x;
				});
				card.goals.forEach(({ v }, g) => {
					const n = this.has(j, got, v);
					if (n > this.has(j, vec, v)) e.recs.push({ id: this.rec('U', j, g, label, n), w: p });
				});
				const now = lanes.map((l) => this.met(j, got, l));
				lanes.forEach((l, k) => {
					if (!card.goals.length || (past && all[k])) return;
					if (!past || !card.five) e.recs.push(...this.partRecs(j, l, met[k], now[k], p));
					if (past && now[k].every(Boolean)) {
						if (card.five) e.recs.push({ id: this.rec('P', j, l, 3), w: p });
						this.into(e, this.complete(j, l, stage.after, got), p);
					}
				});
				if (this.watch >= 0) {
					const was = this.has(j, vec, this.watch);
					const is = this.has(j, got, this.watch);
					for (const l of on) {
						e.recs.push({ id: this.rec('A', j, l, is), w: p });
						if (item === this.items[this.watch].item && was < this.items[this.watch].cap)
							e.recs.push({ id: this.rec('G', j, l, was), w: p });
					}
				}
				if (!past || !now.every((m) => m.every(Boolean)))
					e.to.push(this.move(j, label, stage, got, p));
			}
			if (rest > 1e-15) {
				e.to.push({ row, c, w: rest });
				if (this.watch >= 0)
					for (const l of on)
						e.recs.push({ id: this.rec('A', j, l, this.has(j, vec, this.watch)), w: rest });
			}
			if (this.extras.flows)
				for (const l of on) e.recs.push({ id: this.rec('F', j, l, kind), w: 1 });
		}
		if (this.watch >= 0)
			for (const l of on) {
				const id = this.rec('A', j, l, this.has(j, vec, this.watch));
				s.stay.recs.push({ id, w: 1 });
				s.five.recs.push({ id, w: 1 });
			}
		lanes.forEach((l, k) => {
			if (past && all[k]) return;
			s.short.push({ id: this.rec('X', j, l), w: 1 });
			for (const n of this.waiting(card, past, met[k]))
				s.short.push({ id: this.rec('P', j, l, n), w: 1 });
		});
		card.goals.forEach(({ v }, g) => {
			for (let n = this.has(j, vec, v) + 1; n <= this.items[v].cap; n++)
				s.short.push({ id: this.rec('U', j, g, label, n), w: 1 });
		});
		r.at[c] = s;
	}

	size(): WishSize {
		return {
			rows: this.rows.length,
			slots: this.rows.reduce((n, r) => n + PITY[this.b].hard * this.width(r), 0)
		};
	}
}

/** Moves flattened for the inner loop. */
interface Moves {
	row: Int32Array;
	c: Int32Array;
	w: Float64Array;
}

const flat = (to: Move[]): Moves => {
	// Several ways to the same place are one.
	const by = new Map<string, Move>();
	for (const m of to) {
		const key = `${m.row}|${m.c}`;
		const x = by.get(key);
		if (x) x.w += m.w;
		else by.set(key, { ...m });
	}
	const ms = [...by.values()];
	return {
		row: Int32Array.from(ms, (m) => m.row),
		c: Int32Array.from(ms, (m) => m.c),
		w: Float64Array.from(ms, (m) => m.w)
	};
};

function* runWish(
	t: TargetPlan,
	b: PityBanner,
	model: ModelSettings,
	extras: Extras
): Generator<undefined, WishRun> {
	const prog = new WishProgram(t, b, model, extras);
	const { rows, js } = prog;
	const { origin, plan } = t;
	const h5 = PITY[b].hard;
	const { hard: h4, softAt, featured } = FOUR_STAR[b];
	const G = featured > 0 ? 2 : 1;
	const P4 = h4 + 1;
	const r5 = Float64Array.from({ length: h5 }, (_, p) => rate(b, p + 1));
	const r4 = Float64Array.from({ length: P4 }, (_, k) => rate4(b, k + 1));
	/** The 4★ pities 0 … below − 1 share the base rate. */
	const below = softAt - 1;
	const q0 = r4[0];

	/** By 5★ pity, 4★ guarantee, copies and 4★ pity; the last three as one slot without a 4★ state. */
	const st = rows.map((r) => new Float64Array(h5 * prog.width(r)));
	/** 5★s waiting for the pull to end: a 5★ may lead back to a row the pull has still to take. */
	const arrive = rows.map((r) => new Float64Array(prog.width(r)));
	const arrived = new Uint8Array(rows.length);
	const lo = new Int32Array(rows.length).fill(h5);
	const hi = new Int32Array(rows.length).fill(-1);
	const flats = rows.map((r) =>
		r.at.map((s) => ({ five: flat(s.five.to), f: flat(s.f.to), o: flat(s.o.to) }))
	);

	let room = 1024;
	const recs = prog.recs.map(() => new Float64Array(room));
	const miss = new Float64Array(recs.length);
	const note = (xs: { id: number; w: number }[], l: number, m: number) => {
		for (const x of xs) recs[x.id][l] += m * x.w;
	};

	// The start: every path at the wish's own pity and 4★ state.
	const { pity: p50, fourStar } = plan.start[b];
	const sigma = fourStarStartState(b, p50, fourStar);
	const four = (r: number) => prog.four[rows[r].j];
	for (const { effect, w } of prog.first) {
		note(effect.recs, 0, w);
		for (const m of effect.to) {
			const C = rows[m.row].vecs.length;
			const base = p50 * prog.width(rows[m.row]);
			if (!four(m.row)) st[m.row][base + m.c] += w * m.w;
			else
				for (let p4 = 0; p4 < P4; p4++)
					for (let g = 0; g < G; g++)
						st[m.row][base + (g * C + m.c) * P4 + p4] += w * m.w * sigma[p4 * G + g];
			lo[m.row] = Math.min(lo[m.row], p50);
			hi[m.row] = Math.max(hi[m.row], p50);
		}
	}

	const most = Math.max(...rows.map((r) => r.vecs.length));
	const hitF = new Float64Array(most);
	const hitO = new Float64Array(most);
	const sumF = new Float64Array(most);
	const sumO = new Float64Array(most);
	const kept = new Float64Array(most);
	const counted = extras.watch !== undefined;

	/** One pull for the rows in `order` (each only moves on, 5★s aside, to rows before it there). */
	function* pull(order: number[], l: number): Generator<undefined, void> {
		for (const r of order) {
			const pLo = lo[r];
			const pHi = hi[r];
			if (pLo > pHi) continue;
			const s = st[r];
			const C = rows[r].vecs.length;
			const W = prog.width(rows[r]);
			const has4 = four(r);
			const PC = P4 * C;
			const fl = flats[r];
			const out = new Float64Array(W);
			for (let p5 = pHi; p5 >= pLo; p5--) {
				const q5 = r5[p5];
				const stay = 1 - q5;
				const src = p5 * W;
				const dst = src + W;
				const goes = q5 < 1;
				if (!has4) {
					for (let c = 0; c < C; c++) {
						const w = s[src + c];
						out[c] += w * q5;
						if (goes) kept[c] += s[dst + c] = w * stay;
					}
					continue;
				}
				for (let c = 0; c < C; c++) {
					let fc = 0;
					let oc = 0;
					let low = 0;
					let high = 0;
					for (let g = 0; g < G; g++) {
						const k = (g * C + c) * P4;
						const from = src + k;
						const to = dst + k + 1;
						const push = k + 1;
						let hit = 0;
						if (goes) {
							let sum = 0;
							const pass = stay * (1 - q0);
							for (let p4 = 0; p4 < below; p4++) {
								const w = s[from + p4];
								sum += w;
								out[push + p4] += w * q5;
								s[to + p4] = w * pass;
							}
							low += sum;
							hit = sum * q0;
							for (let p4 = below; p4 < h4; p4++) {
								const w = s[from + p4];
								const x = w * stay * (1 - r4[p4]);
								hit += w * r4[p4];
								high += x;
								out[push + p4] += w * q5;
								s[to + p4] = x;
							}
						} else for (let p4 = 0; p4 < h4; p4++) out[push + p4] += s[from + p4] * q5;
						// The top 4★ pity, held after a 5★ took the pull a 4★ was due on.
						const w = s[from + h4];
						out[k + h4] += w * q5;
						hit = (hit + w) * stay;
						if (g) fc += hit;
						else {
							fc = hit * featured;
							oc = hit * (1 - featured);
						}
					}
					hitF[c] = fc;
					hitO[c] = oc;
					kept[c] += low * stay * (1 - q0) + high;
				}
				if (!goes) continue;
				for (let k = 0; k < G * C; k++) s[dst + k * P4] = 0;
				for (let kind = 0; kind < 2; kind++) {
					const hits = kind ? hitO : hitF;
					const sums = kind ? sumO : sumF;
					// An off-banner 4★ makes the next one featured, where a wish has featured ones.
					const g = kind ? G - 1 : 0;
					for (let c = 0; c < C; c++) {
						const h = hits[c];
						if (h === 0) continue;
						sums[c] += h;
						const { row, c: cs, w } = kind ? fl[c].o : fl[c].f;
						for (let m = 0; m < row.length; m++) {
							const to = row[m];
							if (to === r) {
								s[dst + (g * C + cs[m]) * P4] += h * w[m];
								continue;
							}
							// On to a later card, whose rows have taken this pull.
							const C2 = rows[to].vecs.length;
							const at = (p5 + 1) * prog.width(rows[to]);
							st[to][at + (four(to) ? (g * C2 + cs[m]) * P4 : cs[m])] += h * w[m];
							if (lo[to] > p5 + 1) lo[to] = p5 + 1;
							if (hi[to] < p5 + 1) hi[to] = p5 + 1;
						}
					}
				}
			}
			s.fill(0, pLo * W, (pLo + 1) * W);
			lo[r] = pLo + 1;
			hi[r] = Math.min(pHi + 1, h5 - 1);
			for (let c = 0; c < C; c++) {
				const at = rows[r].at[c];
				let five = 0;
				if (has4)
					for (let g = 0; g < G; g++)
						for (let p4 = 0; p4 < P4; p4++) five += out[g * PC + c * P4 + p4];
				else five = out[c];
				if (five > 0) {
					note(at.five.recs, l, five);
					const { row, c: cs, w } = fl[c].five;
					for (let m = 0; m < row.length; m++) {
						const to = row[m];
						const into = arrive[to];
						const C2 = rows[to].vecs.length;
						arrived[to] = 1;
						if (!has4 || !four(to)) into[cs[m]] += five * w[m];
						else
							for (let g = 0; g < G; g++)
								for (let p4 = 0; p4 < P4; p4++)
									into[(g * C2 + cs[m]) * P4 + p4] += out[(g * C + c) * P4 + p4] * w[m];
					}
				}
				if (sumF[c] > 0) note(at.f.recs, l, sumF[c]);
				if (sumO[c] > 0) note(at.o.recs, l, sumO[c]);
				if (counted) note(at.stay.recs, l, kept[c]);
			}
			sumF.fill(0);
			sumO.fill(0);
			kept.fill(0);
			if (spend((pHi - pLo + 2) * W)) yield;
		}
		for (let r = 0; r < rows.length; r++) {
			if (!arrived[r]) continue;
			arrived[r] = 0;
			const into = arrive[r];
			for (let k = 0; k < into.length; k++) st[r][k] += into[k];
			into.fill(0);
			lo[r] = 0;
			if (hi[r] < 0) hi[r] = 0;
		}
	}

	const live = (order: number[]) => {
		let m = 0;
		for (const r of order) if (lo[r] <= hi[r]) for (const w of st[r]) m += w;
		return m;
	};
	/** Rows of the cards `from` … `to`, later cards first. */
	const orderOf = (from: number, to: number) =>
		rows
			.flatMap((x, r) => (js[x.j] >= from && js[x.j] <= to ? [r] : []))
			.sort((x, y) => rows[y].j - rows[x].j);
	/** The first card after the origin with a target: every curve before it is guaranteed. */
	const goalAt = t.cards.findIndex((c, i) => i > origin && c.goals.length > 0);
	const own = (from: number, to: number) =>
		js.some((i) => i >= from && i <= to && t.cards[i].goals.length > 0);

	// Up to the origin's card, with the clock stopped.
	if (origin >= 0) {
		const order = orderOf(0, origin);
		const cut = own(0, origin);
		for (let l = 1; l <= MAX_PULLS || !cut; l++) {
			yield* pull(order, 0);
			if (!order.some((r) => lo[r] <= hi[r])) break;
			if (cut && l % 16 === 0 && live(order) < CUT) break;
		}
		// What is cut off would have reached it too: the caller divides it out.
		for (const r of order) {
			st[r].fill(0);
			lo[r] = h5;
			hi[r] = -1;
		}
	}

	const order = orderOf(origin + 1, t.cards.length);
	const ends = exactEnds(prog, t, goalAt, st, lo, hi);
	const cut = own(origin + 1, t.cards.length);
	/** After an origin, rows whose curves are guaranteed: they run until nothing is left in them. */
	const exact =
		origin >= 0 && goalAt >= 0
			? order.filter(
					(r) => js[rows[r].j] < goalAt || (js[rows[r].j] === goalAt && !('after' in rows[r].stage))
				)
			: [];
	let capped = false;
	for (let l = 1; ; l++) {
		if (!order.some((r) => lo[r] <= hi[r])) break;
		if (l === room) {
			room *= 2;
			recs.forEach((x, k) => {
				recs[k] = new Float64Array(room);
				recs[k].set(x);
			});
		}
		yield* pull(order, l);
		if (!cut) continue;
		const last = l >= MAX_PULLS;
		if (!last && l % 16 !== 0) continue;
		if (exact.some((r) => lo[r] <= hi[r])) continue;
		const left = live(order);
		if (!last && left >= CUT) continue;
		capped = left >= CUT;
		for (const r of order) {
			if (lo[r] > hi[r]) continue;
			const C = rows[r].vecs.length;
			const W = prog.width(rows[r]);
			for (let p5 = lo[r]; p5 <= hi[r]; p5++)
				for (let k = 0; k < W; k++) {
					const m = st[r][p5 * W + k];
					if (m === 0) continue;
					const c = four(r) ? Math.floor(k / P4) % C : k;
					for (const x of rows[r].at[c].short) miss[x.id] += m * x.w;
				}
		}
		break;
	}

	// The records, by what they are.
	const run: WishRun = {
		b,
		capped,
		cards: js.map((i) => ({
			i,
			done: new Map(),
			curves: new Map(),
			copies: t.cards[i].goals.map(() => new Map()),
			parts: new Map(),
			left: new Map(),
			flows: new Map(),
			held: new Map(),
			gains: new Map(),
			doneWith: new Map()
		}))
	};
	const slot = <T>(m: ByLabel<T>, key: string, make: () => T): T => {
		let x = m.get(key);
		if (!x) m.set(key, (x = { label: key ? key.split(',').map(Number) : [], v: make() }));
		return x.v;
	};
	const empty = (): Law => ({ d: { start: 0, p: new Float64Array(0) }, miss: 0, to: Infinity });
	const C = (extras.watch?.cap ?? 0) + 1;
	const grids = new Map<ByLabel<Grid>, Map<string, Float64Array[]>>();
	prog.recs.forEach((key, id) => {
		const [kind, pos, ...rest] = key.split('|');
		const card = run.cards[Number(pos)];
		const law: Law = {
			d: trim({ start: 0, p: recs[id] }),
			miss: miss[id],
			to: ends.get(id) ?? Infinity
		};
		const put = (xs: Law[], n: number) => {
			while (xs.length <= n) xs.push(empty());
			xs[n] = law;
		};
		if (kind === 'D') slot(card.done, rest[0], () => law);
		else if (kind === 'M')
			put(
				slot(card.curves, rest[0], () => []),
				Number(rest[1])
			);
		else if (kind === 'U')
			put(
				slot(card.copies[Number(rest[0])], rest[1], () => []),
				Number(rest[2])
			);
		else if (kind === 'P')
			put(
				slot(card.parts, rest[0], () => []),
				Number(rest[1])
			);
		else if (kind === 'X') slot(card.left, rest[0], () => law.miss);
		else if (kind === 'F')
			slot<[Dist, Dist]>(card.flows, rest[0], () => [empty().d, empty().d])[
				rest[1] === 'f' ? 0 : 1
			] = law.d;
		else {
			const to = kind === 'A' ? card.held : kind === 'G' ? card.gains : card.doneWith;
			let by = grids.get(to);
			if (!by) grids.set(to, (by = new Map()));
			let xs = by.get(rest[0]);
			if (!xs) by.set(rest[0], (xs = []));
			xs[Number(rest[1])] = recs[id];
		}
	});
	for (const [to, by] of grids)
		for (const [key, xs] of by) {
			const p = new Float64Array(room * C);
			xs.forEach((x, c) => {
				for (let l = 0; l < room; l++) p[l * C + c] = x[l];
			});
			slot(to, key, () => trimGrid({ start: 0, n: room, C, p }));
			yield;
		}
	return run;
}

/**
 * The most pulls each curve that no target can delay takes, from the states paths start in: every 5★
 * as late as it can be. Exact, where the DP's last chances could underflow.
 */
function exactEnds(
	prog: WishProgram,
	t: TargetPlan,
	goalAt: number,
	st: Float64Array[],
	lo: Int32Array,
	hi: Int32Array
): Map<number, number> {
	const { rows, js, b } = prog;
	const out = new Map<number, number>();
	/** The latest pull a row's next 5★ can come on. */
	const next = new Map<number, number>();
	const todo: number[] = [];
	const reach = (r: number, by: number) => {
		const i = js[rows[r].j];
		if (goalAt >= 0 && (i > goalAt || 'after' in rows[r].stage)) return;
		if ((next.get(r) ?? 0) >= by) return;
		next.set(r, by);
		todo.push(r);
	};
	rows.forEach((x, r) => {
		if (js[x.j] <= t.origin) return;
		const W = prog.width(x);
		for (let p5 = lo[r]; p5 <= hi[r]; p5++)
			if (st[r].subarray(p5 * W, (p5 + 1) * W).some((m) => m > 0))
				reach(r, firstIntervalMax(b, p5));
	});
	for (let r = todo.pop(); r !== undefined; r = todo.pop()) {
		const by = next.get(r)!;
		for (const s of rows[r].at) {
			for (const { id } of s.five.recs) {
				const [kind, pos, , n] = prog.recs[id].split('|');
				const i = js[Number(pos)];
				// The first target's card has its 5★s in time, its targets there before them (1) or not (2).
				const part = kind === 'P' && t.cards[i].five && (n === '1' || n === '2');
				if (kind === 'M' || part || (kind === 'D' && (goalAt < 0 || i < goalAt)))
					out.set(id, Math.max(out.get(id) ?? 0, by));
			}
			for (const m of s.five.to) reach(m.row, by + intervalMax(b));
		}
	}
	// A card done before the clock starts takes none of these pulls.
	prog.recs.forEach((key, id) => {
		const [kind, pos] = key.split('|');
		if (kind === 'D' && js[Number(pos)] <= t.origin) out.set(id, 0);
	});
	return out;
}

const runCache = new Lru<WishRun>(12);

/** Empties the per-wish cache, for tests. */
export function clearTargetCache(): void {
	runCache.clear();
}

/** All of a wish's DP that depends on the plan. */
function runKey(t: TargetPlan, b: PityBanner, model: ModelSettings, extras: Extras): string {
	const { plan, cards, vars, origin } = t;
	const items = [
		...new Set([
			...vars.map((v) => v.item),
			...(extras.watch ? [extras.watch.item] : []),
			...(extras.flows ? plan.fourStars.map((_, k) => k) : [])
		])
	];
	const { flows, watch } = extras;
	return JSON.stringify({
		b,
		start: plan.start[b],
		model,
		origin,
		flows,
		// By place among the items, as the targets are: the list's order can change under a cached run.
		watch: watch && [items.indexOf(watch.item), watch.cap],
		vars: vars.map(({ item, wish, cap, first, last }) => [
			items.indexOf(item),
			wish,
			cap,
			first,
			last
		]),
		cards: cards.map((c, i) => ({
			// Other wishes' cards matter by their place and by whether they can give a target copies.
			...(c.o.kind === b
				? { i, spec: c.five ? objectiveSpecKey(c.o) : null, goals: c.goals }
				: { other: c.o.kind }),
			shares: items.map((k) => {
				const f = plan.fourStars[k];
				const s = fourStarShares(plan.pools, c.o, f.type, f.roles[c.i]);
				return c.o.kind === b ? s : s.f > 0 || s.o > 0;
			})
		}))
	});
}

function* wishRun(
	t: TargetPlan,
	b: PityBanner,
	model: ModelSettings,
	extras: Extras
): Generator<undefined, WishRun> {
	const key = runKey(t, b, model, extras);
	const hit = runCache.get(key);
	if (hit) return hit;
	const run = yield* runWish(t, b, model, extras);
	runCache.set(key, run);
	return run;
}

/** The DPs' sizes, before running them: what the size limit reads. */
export function targetSize(t: TargetPlan, model: ModelSettings, extras: Extras = {}): WishSize {
	const out = { rows: 0, slots: 0 };
	for (const b of wishesOf(t)) {
		const { rows, slots } = new WishProgram(t, b, model, extras).size();
		out.rows += rows;
		out.slots += slots;
	}
	return out;
}

const wishesOf = (t: TargetPlan) => [...new Set(t.cards.map((c) => c.o.kind))];

// -- Combining the wishes -----------------------------------------------------------------------------

/** A milestone's pulls from the plan's start (or the origin). */
export interface PlanLaw {
	pmf: Dist;
	/** The fewest pulls it can take, and the most (Infinity without a guarantee). */
	from: number;
	to: number;
	/** The chance it is still ahead at the last count worked out. */
	miss: number;
}

/**
 * The two orders a card's parts can finish in: `first`, then the other too (`then`). `held` is the
 * chance the DPs stopped with only that first one finished, and `neither` with none.
 */
export interface Orders {
	orders: { first: PlanLaw; then: PlanLaw; held: number }[];
	neither: number;
}

/** A sum of laws, and of their convolutions. */
class LawSum {
	private acc = new DistAccumulator();
	from = Infinity;
	to = -Infinity;
	miss = 0;
	add(d: Dist, w: number, from: number, to: number) {
		if (!d.p.length) return;
		this.acc.add(d, w);
		this.from = Math.min(this.from, from);
		this.to = Math.max(this.to, to);
	}
	get dist() {
		return this.acc.toDist();
	}
}

/** The other wishes' pulls before a card, given its wish's label. */
interface Before {
	d: Dist;
	mass: number;
	from: number;
	to: number;
}

const massOf = (d: Dist) => d.p.reduce((s, x) => s + x, 0);

/**
 * Where a curve without a guarantee stops: the first count with less than CUT still ahead, `miss` of
 * it past those worked out; or `last`, the last of those.
 */
export function lastCount({ start, p }: Dist, miss: number, last = Infinity): number {
	let k = p.length - 1;
	for (let left = miss; k > 0; k--) if ((left += p[k]) >= CUT) break;
	return Math.min(start + k, last);
}

export class Combined {
	private readonly runs = new Map<PityBanner, WishRun>();
	private readonly befores = new Map<string, Before>();
	private readonly pairs = new Map<string, Dist>();
	private readonly short: number[] = [];
	private norm = 1;

	private constructor(
		private readonly t: TargetPlan,
		runs: WishRun[]
	) {
		for (const r of runs) this.runs.set(r.b, r);
	}

	static *of(
		t: TargetPlan,
		model: ModelSettings,
		extras: Extras = {}
	): Generator<undefined, Combined> {
		const runs: WishRun[] = [];
		for (const b of wishesOf(t)) runs.push(yield* wishRun(t, b, model, extras));
		const c = new Combined(t, runs);
		if (t.origin >= 0) {
			// Paths cut off before the origin: the chances after it are given that it was reached.
			const done = yield* c.done(t.origin);
			c.norm = massOf(done.pmf);
		}
		return c;
	}

	private wish = (i: number) => this.t.cards[i].o.kind;
	private card = (i: number) => this.runs.get(this.wish(i))!.cards.find((c) => c.i === i)!;

	/** Whether a curve on card i is worked out only to MAX_PULLS. */
	limited(i: number): boolean {
		return this.t.cards.some(
			(c, k) => k > this.t.origin && k <= i && c.goals.length > 0 && this.runs.get(c.o.kind)!.capped
		);
	}

	/** Targets whose ζ is settled by card i, with its own (`inclusive`) or without. */
	private settled(i: number, inclusive: boolean): number[] {
		return this.t.vars.flatMap((v, k) => (v.first < i || (inclusive && v.first === i) ? [k] : []));
	}

	/** The last card before i on every other wish pulled by then, by the labels that matter at i. */
	private others(i: number, vs: number[]) {
		return [...this.runs.values()].flatMap((run) => {
			if (run.b === this.wish(i)) return [];
			const card = run.cards.findLast((c) => c.i < i);
			if (!card) return [];
			const by = new Map<string, { label: Label; sum: LawSum }>();
			for (const { label, v } of card.done.values()) {
				const l = label.map((x, k) => (vs.includes(k) ? x : -1));
				const key = l.join();
				let x = by.get(key);
				if (!x) by.set(key, (x = { label: l, sum: new LawSum() }));
				x.sum.add(v.d, 1, v.d.start, v.to);
			}
			return [{ run, card, by }];
		});
	}

	/** ζ = Σ e for each target settled, with these labels per wish. */
	private agrees(vs: number[], labels: Map<PityBanner, Label>): boolean {
		return vs.every((k) => {
			const { wish, cap } = this.t.vars[k];
			let e = 0;
			for (const [b, l] of labels) if (b !== wish) e += Math.max(0, l[k]);
			return (labels.get(wish)?.[k] ?? 0) === Math.min(cap, e);
		});
	}

	/** The other wishes' pulls before card i, over their labels that agree with this one. */
	private *before(i: number, label: Label, inclusive: boolean): Generator<undefined, Before> {
		const vs = this.settled(i, inclusive);
		const key = `${i}|${inclusive}|${label.map((x, k) => (vs.includes(k) ? x : -1))}`;
		const hit = this.befores.get(key);
		if (hit) return hit;
		const others = this.others(i, vs);
		const sum = new LawSum();
		const self = this.wish(i);
		if (!others.length) {
			if (this.agrees(vs, new Map([[self, label]])))
				sum.add({ start: 0, p: Float64Array.of(1) }, 1, 0, 0);
		} else if (others.length === 1) {
			const [{ run, by }] = others;
			for (const x of by.values()) {
				const labels = new Map([
					[self, label],
					[run.b, x.label]
				]);
				if (this.agrees(vs, labels)) sum.add(x.sum.dist, 1, x.sum.from, x.sum.to);
			}
		} else {
			const [p, q] = others;
			for (const [ka, a] of p.by)
				for (const [kb, b] of q.by) {
					const labels = new Map([
						[self, label],
						[p.run.b, a.label],
						[q.run.b, b.label]
					]);
					if (!this.agrees(vs, labels)) continue;
					const pair = `${p.card.i}|${ka}|${q.card.i}|${kb}`;
					let d = this.pairs.get(pair);
					if (!d) this.pairs.set(pair, (d = yield* convolveSliced(a.sum.dist, b.sum.dist)));
					sum.add(d, 1, a.sum.from + b.sum.from, a.sum.to + b.sum.to);
				}
		}
		const d = sum.dist;
		const out = { d, mass: massOf(d), from: sum.from, to: sum.to };
		this.befores.set(key, out);
		return out;
	}

	private *place(
		i: number,
		laws: Iterable<{ label: Label; v: Law }>,
		inclusive: boolean
	): Generator<undefined, LawSum> {
		const sum = new LawSum();
		for (const { label, v } of laws) {
			if (!v.d.p.length && !v.miss) continue;
			const b = yield* this.before(i, label, inclusive);
			if (!b.d.p.length) continue;
			sum.miss += v.miss * b.mass;
			if (v.d.p.length)
				sum.add(yield* convolveSliced(b.d, v.d), 1, v.d.start + b.from, v.to + b.to);
		}
		return sum;
	}

	/** The chance the DPs stopped on a card up to i. */
	private *shortBy(i: number): Generator<undefined, number> {
		if (i <= this.t.origin) return 0;
		if (this.short[i] === undefined) {
			let s = yield* this.shortBy(i - 1);
			for (const { label, v } of this.card(i).left.values())
				if (v > 0) s += v * (yield* this.before(i, label, true)).mass;
			this.short[i] = s;
		}
		return this.short[i];
	}

	private scaled(sum: LawSum) {
		const { start, p } = sum.dist;
		const pmf = { start, p: this.norm === 1 ? p : p.map((x) => x / this.norm) };
		return { pmf, from: sum.from, to: sum.to };
	}

	private *finish(i: number, sum: LawSum): Generator<undefined, PlanLaw> {
		return {
			...this.scaled(sum),
			miss: (sum.miss + (yield* this.shortBy(i - 1))) / this.norm
		};
	}

	/** Card i done. */
	*done(i: number): Generator<undefined, PlanLaw> {
		const vs = this.settled(i, true);
		// By the label that matters here: what this wish gave a later target doesn't.
		const laws = [...this.card(i).done.values()].map(({ label, v }) => ({
			label: label.map((x, k) => (vs.includes(k) ? x : -1)),
			v
		}));
		const sum = yield* this.place(i, laws, true);
		const out = yield* this.finish(i, sum);
		return { ...out, miss: (yield* this.shortBy(i)) / this.norm };
	}

	/** Card i's 5★ curves (`curveCount`). */
	*curves(i: number): Generator<undefined, PlanLaw[]> {
		const out: PlanLaw[] = [];
		const n = curveCount(this.t.cards[i].o);
		for (let m = 0; m < n; m++) {
			const laws = [...this.card(i).curves.values()].flatMap(({ label, v }) =>
				v[m] ? [{ label, v: v[m] }] : []
			);
			out.push(yield* this.finish(i, yield* this.place(i, laws, false)));
		}
		return out;
	}

	/** Copies 1 … need of goal g on card i, on top of those from other wishes. */
	*copies(i: number, g: number): Generator<undefined, PlanLaw[]> {
		const { v, need } = this.t.cards[i].goals[g];
		const card = this.card(i);
		// Every label the card can be done with, by the one it was entered with.
		const lanes = [...new Set([...card.left.keys(), ...card.parts.keys(), ...card.done.keys()])];
		const zs = new Map<string, Label>();
		const vs = this.settled(i, true);
		for (const key of lanes) {
			const l = key.split(',').map(Number);
			const cut = l.map((x, k) => (vs.includes(k) ? x : -1));
			zs.set(cut.join(), cut);
		}
		const out: PlanLaw[] = [];
		for (let n = 1; n <= need; n++) {
			const laws = [...card.copies[g].values()].flatMap(({ label, v: by }) =>
				[...zs.values()]
					.filter((l) => label.every((x, k) => x < 0 || !vs.includes(k) || x === l[k]))
					.map((l) => ({ label: l, v: by[Math.max(0, n - l[v])] }))
					.filter((x) => x.v)
			);
			out.push(yield* this.finish(i, yield* this.place(i, laws, true)));
		}
		return out;
	}

	/** Card i's parts (`WishCard.parts`), none of them wished for before the cards before it are done. */
	private *partLaws(i: number, count: number): Generator<undefined, PlanLaw[]> {
		const out: PlanLaw[] = [];
		for (let k = 0; k < count; k++) {
			const laws = [...this.card(i).parts.values()].flatMap(({ label, v }) =>
				v[k] ? [{ label, v: v[k] }] : []
			);
			const sum = yield* this.place(i, laws, true);
			out.push({ ...this.scaled(sum), miss: sum.miss / this.norm });
		}
		return out;
	}

	/** At least 1, 2, … of card i's three or more targets, on a card without 5★s. */
	*finished(i: number): Generator<undefined, PlanLaw[]> {
		const short = (yield* this.shortBy(i - 1)) / this.norm;
		const laws = yield* this.partLaws(i, this.t.cards[i].goals.length - 1);
		return laws.map((x) => ({ ...x, miss: x.miss + short }));
	}

	/**
	 * The order card i's two parts finish in: its targets and its 5★s, or its two targets without
	 * any. Null with none to tell apart.
	 */
	*order(i: number): Generator<undefined, Orders | null> {
		const { five, goals } = this.t.cards[i];
		if (five ? !goals.length : goals.length !== 2) return null;
		const [first0, then0, first1, then1] = yield* this.partLaws(i, 4);
		const short = (yield* this.shortBy(i - 1)) / this.norm;
		return {
			orders: [
				{ first: first0, then: then0, held: then0.miss },
				{ first: first1, then: then1, held: then1.miss }
			],
			// Both firsts are short of the paths with neither part finished.
			neither: first0.miss + short
		};
	}

	/** The order a two-target card's 5★s finish in, from its curves (`curves`). */
	*fiveOrder(i: number, curves: PlanLaw[]): Generator<undefined, Orders> {
		const [first0, then0, first1, then1] = curves.slice(-4);
		const short = (yield* this.shortBy(i - 1)) / this.norm;
		// Each curve counts the paths that would still get to it.
		const own = (x: PlanLaw) => x.miss - short;
		return {
			orders: [
				{ first: first0, then: then0, held: Math.max(0, own(then0) - own(first0)) },
				{ first: first1, then: then1, held: Math.max(0, own(then1) - own(first1)) }
			],
			neither: own(first0) + own(first1) + short
		};
	}

	/** With `flows`: a featured and an off-banner 4★ on each of the plan's pulls, from card i. */
	*flows(i: number): Generator<undefined, [Dist, Dist]> {
		const out: Dist[] = [];
		for (const kind of [0, 1]) {
			const laws = [...this.card(i).flows.values()].map(({ label, v }) => ({
				label,
				v: { d: v[kind], miss: 0, to: Infinity }
			}));
			out.push((yield* this.place(i, laws, true)).dist);
		}
		return out as [Dist, Dist];
	}

	/** With `watch`: the other wishes' pulls before card i and the copies they gave. */
	private *beforeWith(i: number, label: Label, C: number): Generator<undefined, Grid | null> {
		const vs = this.settled(i, true);
		const self = this.wish(i);
		const others = [...this.runs.values()].flatMap((run) => {
			const card = run.b === self ? undefined : run.cards.findLast((c) => c.i < i);
			return card ? [{ b: run.b, laws: [...card.doneWith.values()] }] : [];
		});
		const grids: Grid[] = [];
		const pick = function* (
			this: Combined,
			k: number,
			labels: Map<PityBanner, Label>,
			g: Grid | null
		): Generator<undefined, void> {
			if (k === others.length) {
				if (this.agrees(vs, labels))
					grids.push(g ?? { start: 0, n: 1, C: 1, p: Float64Array.of(1) });
				return;
			}
			for (const { label: l, v } of others[k].laws) {
				const next = new Map(labels).set(others[k].b, l);
				// Two grids only where they agree: with the last wish's label every target is settled.
				if (k + 1 === others.length && !this.agrees(vs, next)) continue;
				yield* pick.call(this, k + 1, next, g ? yield* convolve2(g, v, C) : v);
			}
		};
		yield* pick.call(this, 0, new Map([[self, label]]), null);
		if (!grids.length) return null;
		return sumGrids(grids, C);
	}

	/**
	 * With `watch`: P(exactly c copies within N pulls) and P(pull N gives copy c + 1), as in
	 * copycount.ts, for N = 0 … lastPull.
	 */
	*counts(
		C: number,
		lastPull: number
	): Generator<undefined, { dist: Float64Array; gain: Float64Array }> {
		const dist = new Float64Array((lastPull + 1) * C);
		const gain = new Float64Array((lastPull + 1) * C);
		dist[0] = 1;
		const add = (to: Float64Array, g: Grid, top: number) => {
			for (let k = 0; k < g.n; k++) {
				const N = g.start + k;
				if (N < 1 || N > lastPull) continue;
				for (let c = 0; c < Math.min(top, g.C); c++) to[N * C + c] += g.p[k * g.C + c];
			}
		};
		for (let i = 0; i < this.t.cards.length; i++) {
			const card = this.card(i);
			for (const { label, v } of card.held.values()) {
				const before = yield* this.beforeWith(i, label, C);
				if (!before) continue;
				add(dist, yield* convolve2(before, v, C), C);
				const g = card.gains.get(label.join());
				if (g) add(gain, yield* convolve2(before, g.v, C), C - 1);
			}
		}
		// Past the plan's end: P(it ended by pull N with c copies), summed up the pulls.
		const last = this.t.cards.length - 1;
		const ended: Grid[] = [];
		const vs = this.settled(last, true);
		for (const { label, v } of this.card(last).doneWith.values()) {
			const before = yield* this.beforeWith(
				last,
				label.map((x, k) => (vs.includes(k) ? x : -1)),
				C
			);
			if (before) ended.push(yield* convolve2(before, v, C));
		}
		if (ended.length) {
			const end = sumGrids(ended, C);
			const run = new Float64Array(C);
			for (let N = 0; N <= lastPull; N++) {
				// The pull that ends the plan is still one of its cards'.
				const k = N - 1 - end.start;
				if (k >= 0 && k < end.n) for (let c = 0; c < end.C; c++) run[c] += end.p[k * end.C + c];
				for (let c = 0; c < C; c++) dist[N * C + c] += run[c];
			}
		}
		return { dist, gain };
	}
}

function sumGrids(grids: Grid[], C: number): Grid {
	const some = grids.filter((g) => g.n > 0);
	if (!some.length) return { start: 0, n: 0, C, p: new Float64Array(0) };
	const start = Math.min(...some.map((g) => g.start));
	const n = Math.max(...some.map((g) => g.start + g.n)) - start;
	const p = new Float64Array(n * C);
	for (const g of some)
		for (let k = 0; k < g.n; k++)
			for (let c = 0; c < g.C; c++) p[(g.start - start + k) * C + c] += g.p[k * g.C + c];
	return { start, n, C, p };
}
