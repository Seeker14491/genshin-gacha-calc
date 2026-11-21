// Autosave (PLAN.md §4.4). Storage can be missing, full or blocked (private windows, previews), so
// every access is wrapped and the app works without it.
import { sanitizePlan, type UiPlan } from './schema';

export const STORAGE_KEY = 'genshin-gacha-calc:plan';

export function storage(): Storage | null {
	try {
		return globalThis.localStorage ?? null;
	} catch {
		return null;
	}
}

/** Whether this browser keeps what the app saves: storage can exist and still refuse writes. */
export function storageWorks(): boolean {
	try {
		const s = storage();
		if (!s) return false;
		const probe = 'genshin-gacha-calc:probe';
		s.setItem(probe, '1');
		s.removeItem(probe);
		return true;
	} catch {
		return false;
	}
}

export function loadPlan(key = STORAGE_KEY): UiPlan | null {
	try {
		const raw = storage()?.getItem(key);
		return raw ? sanitizePlan(JSON.parse(raw)) : null;
	} catch {
		return null;
	}
}

export function savePlan(plan: UiPlan, key = STORAGE_KEY): boolean {
	try {
		const s = storage();
		if (!s) return false;
		s.setItem(key, JSON.stringify(plan));
		return true;
	} catch {
		return false;
	}
}
