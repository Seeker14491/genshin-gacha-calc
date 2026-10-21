// The planner's reactive state: the editable plan, its validation, autosave, share links and the
// engine results (PLAN.md §2.9, §4.4). One instance for the app.
import {
	validatePlan,
	type FiveStarResult,
	type Issue,
	type WeaponStrategyResult
} from '#lib/engine/index.js';
import { EngineClient, type EngineUpdate } from '../worker/client';
import {
	budgetView,
	counter2Setting,
	defaultPlan,
	MAX_OBJECTIVES,
	newCharacter,
	newWeapon,
	toPlanInput,
	uiIssues,
	type UiPlan
} from './schema';
import { decodeShare, samePlan, shareFromHash, shareUrl } from './share';
import { BACKUP_KEY, loadPlan, removePlan, savePlan, storageWorks } from './storage';

const AUTOSAVE_MS = 250;

export class PlanStore {
	plan = $state<UiPlan>(defaultPlan());
	/** False until the saved or shared plan has been loaded (client only). */
	ready = $state(false);
	/** A share link replaced a different saved plan, which can be restored. */
	sharedOverSaved = $state(false);
	/** The link's share payload could not be read; the saved or default plan is shown instead. */
	shareInvalid = $state(false);
	/** This browser does not keep the plan (storage missing, blocked or full). */
	storageBlocked = $state(false);
	/** The latest engine response, and whether a newer one is on its way. */
	engine = $state<EngineUpdate | null>(null);
	computing = $state(false);

	input = $derived(toPlanInput(this.plan));
	issues: Issue[] = $derived([...uiIssues(this.plan), ...validatePlan(this.input)]);
	hasErrors = $derived(this.issues.some((i) => i.severity === 'error'));
	budget = $derived(budgetView(this.plan));
	/**
	 * A budget being dragged on a chart or slider: every view below follows it, but nothing is
	 * recomputed until it is committed (PLAN.md §2.9).
	 */
	preview = $state<number | null>(null);
	shownBudget = $derived(this.preview ?? this.budget.pulls);
	/** Only a direct budget can be dragged; a currency budget is edited at its sources. */
	canSetBudget = $derived(this.plan.budget.mode === 'pulls');
	/** Confidence for "pulls needed", shared by the chart and the table. */
	confidence = $state(0.9);

	private client: EngineClient | null = null;

	issuesAt(path: string): Issue[] {
		return this.issues.filter((i) => i.path === path);
	}

	strategyFor(id: string): WeaponStrategyResult | null {
		return this.engine?.result?.strategies.find((s) => s.objectiveId === id) ?? null;
	}

	/** Client start-up: load, then keep the engine and the saved copy in sync. Returns a cleanup. */
	start(): () => void {
		this.storageBlocked = !storageWorks();
		this.load();
		const onHash = () => {
			if (shareFromHash(location.hash)) this.load();
		};
		addEventListener('hashchange', onHash);
		this.client = new EngineClient((u) => {
			this.engine = u;
			this.computing = false;
		});
		let first = true;
		let saveTimer: ReturnType<typeof setTimeout> | undefined;
		const flush = () => {
			clearTimeout(saveTimer);
			if (!savePlan($state.snapshot(this.plan))) this.storageBlocked = true;
		};
		const onHide = () => document.visibilityState === 'hidden' && flush();
		addEventListener('visibilitychange', onHide);
		const stop = $effect.root(() => {
			$effect(() => {
				if (this.hasErrors) {
					this.computing = false;
					return;
				}
				const input = $state.snapshot(this.input);
				this.computing = true;
				this.client!.request(input, first);
				first = false;
			});
			$effect(() => {
				JSON.stringify(this.plan); // track every field
				clearTimeout(saveTimer);
				saveTimer = setTimeout(flush, AUTOSAVE_MS);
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

	/** A share link in the hash wins over the saved plan, which is backed up if different. */
	load(): void {
		const saved = loadPlan();
		const payload = shareFromHash(location.hash);
		const shared = payload ? decodeShare(payload, saved ?? defaultPlan()) : null;
		if (payload) history.replaceState(history.state, '', location.pathname + location.search);
		this.shareInvalid = payload !== null && !shared;
		if (shared) {
			if (saved && !samePlan(saved, shared)) {
				savePlan(saved, BACKUP_KEY);
				this.sharedOverSaved = true;
			}
			this.plan = shared;
			savePlan(shared);
		} else if (saved) {
			this.plan = saved;
		}
		this.ready = true;
	}

	restoreBackup(): void {
		const backup = loadPlan(BACKUP_KEY);
		if (backup) this.plan = backup;
		this.keepShared();
	}

	keepShared(): void {
		removePlan(BACKUP_KEY);
		this.sharedOverSaved = false;
	}

	shareLink(): string {
		return shareUrl(location.href, $state.snapshot(this.plan));
	}

	// Objectives -------------------------------------------------------------------------------

	get canAdd(): boolean {
		return this.plan.objectives.length < MAX_OBJECTIVES;
	}

	add(kind: 'character' | 'weapon'): void {
		if (!this.canAdd) return;
		const ids = this.plan.objectives.map((o) => o.id);
		this.plan.objectives.push(kind === 'character' ? newCharacter(ids) : newWeapon(ids));
	}

	remove(index: number): void {
		this.plan.objectives.splice(index, 1);
	}

	move(from: number, to: number): void {
		const list = this.plan.objectives;
		if (to < 0 || to >= list.length || from === to) return;
		const [o] = list.splice(from, 1);
		list.splice(to, 0, o);
	}

	commitBudget(pulls: number): void {
		this.preview = null;
		if (this.canSetBudget) this.plan.budget.pulls = Math.max(0, Math.round(pulls));
	}

	// Settings ---------------------------------------------------------------------------------

	setCounter2(value: number): void {
		this.plan.settings.counter2Win = counter2Setting(value);
	}

	applyHistory(history: FiveStarResult[], counter: 0 | 1 | 2 | 3, guaranteed: boolean): void {
		this.plan.history = history;
		this.plan.start.character.counter = counter;
		this.plan.start.character.guaranteed = guaranteed;
	}
}

export const store = new PlanStore();
