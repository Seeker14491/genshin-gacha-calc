// The planner's reactive state: the editable plan, its validation, autosave, share links and the
// engine results (PLAN.md §2.9, §4.4). One instance for the app.
import { untrack } from 'svelte';
import {
	COPY_CAP,
	COUNTER2_WIN_RANGE,
	DEFAULT_COUNTER2_WIN,
	validatePlan,
	type CounterEvidence,
	type FourStarRole,
	type FourStarType,
	type Issue,
	type MilestoneRef,
	type StrategyResult
} from '#lib/engine/index.js';
import { EngineClient, type EngineUpdate } from '../worker/client';
import {
	budgetView,
	canAddGoal,
	counter2Setting,
	defaultPlan,
	fourStarRoles,
	goalLevels,
	goalsOn,
	laterGoalCard,
	MAX_BUDGET_PARTS,
	MAX_FOUR_STARS,
	MAX_OBJECTIVES,
	moveObjective,
	movePhase,
	newBudgetPart,
	newCharacter,
	newChronicled,
	newFourStar,
	newWeapon,
	partCounted,
	partFor,
	removeObjective,
	setGoal,
	toPlanInput,
	uiIssues,
	type CounterHistory,
	type UiFourStar,
	type UiObjective,
	type UiPlan
} from './schema';
import { assumedIn, type AssumeMode } from './results';
import { decodeShare, samePlan, shareFromHash, shareUrl } from './share';
import { loadPlan, savePlan, storageWorks } from './storage';

const AUTOSAVE_MS = 250;

export class PlanStore {
	plan = $state<UiPlan>(defaultPlan());
	/** False until the saved or shared plan has been loaded (client only). */
	ready = $state(false);
	/** A share link replaced a different plan, which can be restored. */
	sharedOverSaved = $state(false);
	/** That plan, kept here for this visit: the notice to restore it doesn't outlast the page. */
	private setAside: UiPlan | null = null;
	/** The link's share payload could not be read; the saved or default plan is shown instead. */
	shareInvalid = $state(false);
	/** This browser does not keep the plan (storage missing, blocked or full). */
	storageBlocked = $state(false);
	/** The latest engine response, and whether a newer one is on its way. */
	engine = $state<EngineUpdate | null>(null);
	computing = $state(false);

	input = $derived(toPlanInput(this.plan));
	/**
	 * The engine input as text: equal across edits the engine doesn't see, such as the budget or a
	 * currency amount, so those never send a computation (PLAN.md §2.9).
	 */
	private inputKey = $derived(JSON.stringify(this.input));
	issues: Issue[] = $derived([...uiIssues(this.plan), ...validatePlan(this.input)]);
	hasErrors = $derived(this.issues.some((i) => i.severity === 'error'));
	budget = $derived(budgetView(this.plan));
	/** The counter-2 setting for the counter odds shown, or the default while it is out of range. */
	counter2Win = $derived.by(() => {
		const w = this.plan.settings.counter2Win ?? DEFAULT_COUNTER2_WIN;
		return w >= COUNTER2_WIN_RANGE[0] && w <= COUNTER2_WIN_RANGE[1] ? w : DEFAULT_COUNTER2_WIN;
	});
	/**
	 * A pull count picked on the chart or the phone slider to read the results at, apart from the
	 * budget; null follows the budget. Views recompute from the existing result, which doesn't depend
	 * on the budget (PLAN.md §4.3). Cleared whenever the budget changes.
	 */
	explore = $state<number | null>(null);
	/** The pull count every results view reads at. */
	at = $derived(this.explore ?? this.budget.pulls);
	exploring = $derived(this.explore !== null && this.explore !== this.budget.pulls);
	/**
	 * What a change of clears `explore`: the budget, how it is entered (the counted cards' modes), its
	 * unit, and in Starglitter mode the Starglitter left over that joins the refunds. A card that isn't
	 * counted changes none of them.
	 */
	private budgetKey = $derived(
		[
			this.budget.pulls,
			this.plan.budget.starglitter.on ? `fates+${this.budget.starglitterLeft}` : 'pulls',
			...this.plan.budget.parts.flatMap((p) => (partCounted(this.plan, p) ? [p.mode] : []))
		].join('|')
	);
	/** Two or more budget cards, all switched off. */
	budgetOff = $derived(this.plan.budget.parts.every((p) => !partCounted(this.plan, p)));
	/** A counted budget card holds an invalid amount. */
	budgetInvalid = $derived(this.issues.some((i) => i.path.startsWith('budget.')));
	/** Confidence for "pulls needed", shared by the chart and the table. */
	confidence = $state(0.9);
	/** The milestone id pointed at in any view; every view that shows milestones marks it. */
	highlight = $state<string | null>(null);
	/** The results tab: the objectives, or the tracked 4★s' copies (shown while any are tracked). */
	resultsTab = $state<'objectives' | 'copies'>('objectives');
	/**
	 * A milestone assumed reached (PLAN.md §2.12), for this visit only: never saved or shared, and
	 * dropped once a result no longer has it with a milestone after it.
	 */
	assumed = $state<MilestoneRef | null>(null);
	/**
	 * How the later milestones read under it: within the same count, or in pulls counted from it.
	 * Starglitter mode has only the first.
	 */
	assumeMode = $state<AssumeMode>('same');
	/** The milestone whose curves after it the engine is asked for. */
	private afterRef = $derived(
		this.assumed && this.assumeMode === 'after' && !this.input.starglitter ? this.assumed : null
	);
	private afterKey = $derived(JSON.stringify(this.afterRef));
	/** The Advanced settings dialog: opened from the header, or from the custom-Radiance chip. */
	settingsOpen = $state(false);

	private client: EngineClient | null = null;

	issuesAt(path: string): Issue[] {
		return this.issues.filter((i) => i.path === path);
	}

	/** The strategy of a card with several targets, none while the result is for other inputs: with
	 * input errors (nothing is computed until they are fixed) or after the engine failed. */
	strategyFor<K extends StrategyResult['kind']>(
		id: string,
		kind: K
	): Extract<StrategyResult, { kind: K }> | null {
		if (this.hasErrors || this.engine?.error) return null;
		const s = this.engine?.result?.strategies.find((x) => x.objectiveId === id);
		return s?.kind === kind ? (s as Extract<StrategyResult, { kind: K }>) : null;
	}

	/** Client start-up: load, then keep the engine and the saved copy in sync. Returns a cleanup. */
	start(): () => void {
		this.storageBlocked = !storageWorks();
		// Back from another page the store, which outlives the planner, keeps the plan it has: the
		// saved copy may be older, if storage refuses writes.
		this.load(this.ready ? $state.snapshot(this.plan) : loadPlan());
		let saveTimer: ReturnType<typeof setTimeout> | undefined;
		const flush = () => {
			clearTimeout(saveTimer);
			if (!savePlan($state.snapshot(this.plan))) this.storageBlocked = true;
		};
		// A link opened on the page opens over the plan as it is, not as last saved: edits wait for the
		// autosave (5★s just forgotten, say), and storage can refuse them.
		const onHash = () => {
			if (shareFromHash(location.hash)) this.load($state.snapshot(this.plan));
		};
		addEventListener('hashchange', onHash);
		this.client = new EngineClient((u) => {
			this.engine = u;
			this.computing = false;
		});
		let first = true;
		const onHide = () => document.visibilityState === 'hidden' && flush();
		addEventListener('visibilitychange', onHide);
		let sent: string | null = null;
		let sentAfter: string | null = null;
		const stop = $effect.root(() => {
			$effect(() => {
				const key = this.inputKey;
				const afterKey = this.afterKey;
				if (this.hasErrors) {
					this.computing = false;
					return;
				}
				if (key !== sent || afterKey !== sentAfter) {
					// A milestone picked, with the input as last sent, needs no debounce.
					const immediate = first || key === sent;
					sent = key;
					sentAfter = afterKey;
					this.client!.request(
						untrack(() => $state.snapshot(this.input)),
						immediate,
						untrack(() => $state.snapshot(this.afterRef))
					);
					first = false;
				}
				// Back from an input error to the input last sent: computing only while it still runs.
				this.computing = this.client!.busy;
			});
			$effect(() => {
				JSON.stringify(this.plan); // track every field
				clearTimeout(saveTimer);
				saveTimer = setTimeout(flush, AUTOSAVE_MS);
			});
			// A new budget is where the results go back to.
			$effect(() => {
				void this.budgetKey;
				this.explore = null;
			});
			// The assumed milestone goes once a result for the current input lacks it.
			$effect(() => {
				const result = this.engine?.result;
				if (!this.assumed || this.computing || this.hasErrors || !result?.ok) return;
				if (!assumedIn(result, this.assumed)) this.assumed = null;
			});
		});
		return () => {
			stop();
			flush();
			removeEventListener('hashchange', onHash);
			removeEventListener('visibilitychange', onHide);
			this.client?.dispose();
		};
	}

	/** A share link in the hash wins over the plan it opens over (the saved one at start-up, the
	 * one on the page after), which is set aside to restore if different. */
	load(current: UiPlan | null = loadPlan()): void {
		const payload = shareFromHash(location.hash);
		const shared = payload ? decodeShare(payload, current ?? defaultPlan()) : null;
		if (payload) history.replaceState(history.state, '', location.pathname + location.search);
		this.shareInvalid = payload !== null && !shared;
		if (shared) {
			if (current && !samePlan(current, shared)) {
				this.setAside = current;
				this.sharedOverSaved = true;
			}
			this.plan = shared;
			savePlan(shared);
		} else if (current) {
			this.plan = current;
		}
		this.explore = null;
		this.assumed = null;
		this.ready = true;
	}

	restoreBackup(): void {
		if (this.setAside) this.plan = this.setAside;
		this.keepShared();
	}

	keepShared(): void {
		this.setAside = null;
		this.sharedOverSaved = false;
	}

	shareLink(): string {
		return shareUrl(location.href, $state.snapshot(this.plan));
	}

	// Objectives -------------------------------------------------------------------------------

	get canAdd(): boolean {
		return this.plan.objectives.length < MAX_OBJECTIVES;
	}

	add(kind: UiObjective['kind']): void {
		if (!this.canAdd) return;
		const ids = this.plan.objectives.map((o) => o.id);
		const make = { character: newCharacter, weapon: newWeapon, chronicled: newChronicled }[kind];
		this.plan.objectives.push(make(ids));
	}

	remove(index: number): void {
		const o = removeObjective(this.plan.objectives, index, this.plan.fourStars);
		for (const f of this.plan.fourStars) {
			delete f.roles[o.id];
			if (f.goal?.on === o.id) delete f.goal;
		}
	}

	move(from: number, to: number): void {
		moveObjective(this.plan.objectives, from, to, this.plan.fourStars);
	}

	/** Card `index` joins the phase of the card above it, or starts a phase of its own (PLAN.md §1.7). */
	setPhaseJoined(index: number, joined: boolean): void {
		const o = this.plan.objectives[index];
		if (index > 0 && o) o.phaseJoined = joined;
	}

	/** Phase `from` moves to `to`, by their places in `phaseRuns`. */
	movePhase(from: number, to: number): void {
		movePhase(this.plan.objectives, from, to);
	}

	// Tracked 4★s --------------------------------------------------------------------------------

	get canAddFourStar(): boolean {
		return this.plan.fourStars.length < MAX_FOUR_STARS;
	}

	addFourStar(): void {
		if (!this.canAddFourStar) return;
		this.plan.fourStars.push(newFourStar(this.plan.fourStars.map((f) => f.id)));
	}

	removeFourStar(index: number): void {
		this.removeGoal(index);
		this.plan.fourStars.splice(index, 1);
	}

	/**
	 * Another type is another item: all but its name goes back to the defaults, and its target goes. A
	 * weapon starts as limited (PLAN.md §4.2).
	 */
	setFourStarType(index: number, type: FourStarType): void {
		const f = this.plan.fourStars[index];
		if (f.type === type) return;
		this.removeGoal(index);
		f.type = type;
		f.roles = {};
		f.limited = type === 'weapon';
		f.copies = COPY_CAP.weapon;
	}

	/**
	 * Sets a role, leaving the cards before as they read: one with none set can take a character's from
	 * a later card (`fourStarRoles`), so if this changes it, it keeps the one it had as its own.
	 */
	setFourStarRole(index: number, objectiveIndex: number, role: FourStarRole): void {
		const f = this.plan.fourStars[index];
		const { objectives } = this.plan;
		const before = fourStarRoles(this.plan, f);
		f.roles[objectives[objectiveIndex].id] = role;
		fourStarRoles(this.plan, f)
			.slice(0, objectiveIndex)
			.forEach((r, i) => {
				if (r.role !== before[i].role) f.roles[objectives[i].id] = before[i].role;
			});
	}

	/**
	 * "New this version": None everywhere it isn't featured, for a character in its debut version. The
	 * cards past that version still read Off-banner (`fourStarRoles`). A weapon that never drops
	 * off-banner is `limited` instead.
	 */
	newThisVersion(index: number): void {
		const f = this.plan.fourStars[index];
		// Read them all first: each None set can change what the others read as.
		const roles = fourStarRoles(this.plan, f);
		this.plan.objectives.forEach((o, i) => {
			if (roles[i].role !== 'featured') f.roles[o.id] = 'none';
		});
	}

	/** Starglitter mode can't be turned on with a 4★ target in the plan (PLAN.md §1.9). */
	get starglitterLocked(): boolean {
		return !this.plan.budget.starglitter.on && this.plan.fourStars.some((f) => f.goal);
	}

	// 4★ targets (PLAN.md §1.9) ------------------------------------------------------------------

	/** Tracked 4★ `j` is wanted on card `index` too, and featured there or in the wish's list. */
	addGoal(index: number, j: number): void {
		const f = this.plan.fourStars[j];
		const o = this.plan.objectives[index];
		if (!f || !o || f.goal) return;
		setGoal(this.plan, f, { on: o.id, ...goalLevels(f.type) });
	}

	/** Tracks another 4★, wanted on card `index`. Returns its place in the list, or −1. */
	addNewGoal(index: number, type: FourStarType): number {
		if (!canAddGoal(this.plan, index)) return -1;
		// With its target from the start: a tracked 4★ keeps the roles it read, and this one has none.
		const f: UiFourStar = {
			...newFourStar(this.plan.fourStars.map((x) => x.id)),
			type,
			limited: type === 'weapon',
			goal: { on: this.plan.objectives[index].id, ...goalLevels(type) }
		};
		return this.plan.fourStars.push(f) - 1;
	}

	/** The 4★ stays tracked, with the role it has. A card left without a target wants its 5★ again. */
	removeGoal(j: number): void {
		const f = this.plan.fourStars[j];
		const on = f?.goal?.on;
		if (on === undefined) return;
		setGoal(this.plan, f, null);
		if (goalsOn(this.plan.fourStars, on).length) return;
		const o = this.plan.objectives.find((x) => x.id === on);
		if (o) delete o.fiveStar;
	}

	/** Whether card `index` wants its 5★, or only its 4★ targets, which it then needs. */
	setFiveStar(index: number, wanted: boolean): void {
		const o = this.plan.objectives[index];
		if (wanted) delete o.fiveStar;
		else if (goalsOn(this.plan.fourStars, o.id).length) o.fiveStar = false;
	}

	/**
	 * Card `index`'s targets move to the later card they belong on (`laterGoalCard`), and the card
	 * goes if it wanted only them. Returns that card's id, or null.
	 */
	moveGoalsLater(index: number): string | null {
		const to = laterGoalCard(this.plan, index);
		if (to < 0) return null;
		const from = this.plan.objectives[index];
		const { id } = this.plan.objectives[to];
		for (const { f } of goalsOn(this.plan.fourStars, from.id)) {
			setGoal(this.plan, f, { ...f.goal, on: id });
		}
		if (from.fiveStar === false) this.remove(index);
		return id;
	}

	// Budget and the explored pull count ---------------------------------------------------------

	setExplore(pulls: number): void {
		this.explore = Math.max(0, Math.round(pulls));
	}

	/**
	 * What counted direct card `index` would hold for the explored count to be the budget, the other
	 * cards unchanged; null when not exploring or it can't (a currency card comes from its sources).
	 */
	exploreFor(index: number): number | null {
		return this.exploring && this.explore !== null ? partFor(this.plan, index, this.explore) : null;
	}

	exploreAsBudget(index: number): void {
		const pulls = this.exploreFor(index);
		if (pulls === null) return;
		this.plan.budget.parts[index].pulls = pulls;
		this.explore = null;
	}

	get canAddBudget(): boolean {
		return this.plan.budget.parts.length < MAX_BUDGET_PARTS;
	}

	addBudget(): void {
		if (!this.canAddBudget) return;
		const parts = this.plan.budget.parts;
		parts.push(newBudgetPart(parts.map((p) => p.id)));
	}

	/** The last card stays, and is counted again: alone it has no switch. */
	removeBudget(index: number): void {
		const parts = this.plan.budget.parts;
		if (parts.length < 2) return;
		parts.splice(index, 1);
		if (parts.length === 1) parts[0].on = true;
	}

	// Settings ---------------------------------------------------------------------------------

	setCounter2(value: number): void {
		this.plan.settings.counter2Win = counter2Setting(value);
	}

	/** The helper's result: the 5★s that give the counter's odds, and the guarantee they leave. */
	applyHistory(history: CounterHistory, counter: CounterEvidence, guaranteed: boolean): void {
		this.plan.history = history;
		this.plan.start.character.counter = counter;
		this.plan.start.character.guaranteed = guaranteed;
	}

	/** The helper saved with no 5★s: they are forgotten, and a counter they gave goes back to
	 * Unknown, the odds with no 5★s known. A counter set by hand, and the guarantee, stay. So it
	 * goes in the plan a share link set aside too, to restore. */
	forgetHistory(): void {
		forgetIn(this.plan);
		if (this.setAside) forgetIn(this.setAside);
	}
}

function forgetIn(plan: UiPlan): void {
	plan.history = { results: [], sinceV5: false, lostBeforeV5: null };
	const ch = plan.start.character;
	if (typeof ch.counter === 'object') ch.counter = 'unknown';
}

export const store = new PlanStore();
