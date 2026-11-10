// Share links (PLAN.md §4.4): the plan as compact JSON → base64url in the URL hash, so the app
// never needs a server. Display settings and the counter helper's history stay local, and so do
// the settings the shared plan doesn't use: the currency amounts in pulls mode, the Starglitter
// slider and pools with Starglitter mode off. The counter-2 setting and the Event pools are included
// only when set, so a link made with the defaults follows future recalibrations and new characters.
import { sanitizePlan, type UiPlan } from './schema';

export const SHARE_PARAM = 'p';

/** Everything that defines the plan, without local preferences. */
function shareable(plan: UiPlan): unknown {
	return {
		v: plan.v,
		start: plan.start,
		objectives: plan.objectives.map((o) => {
			if (o.kind !== 'weapon') return o;
			const { secondary, ...rest } = o;
			return { ...rest, ...(secondary && { secondary }) };
		}),
		budget: {
			...(plan.budget.mode === 'pulls'
				? { mode: 'pulls', pulls: plan.budget.pulls }
				: { mode: 'currency', currency: plan.budget.currency }),
			...(plan.budget.starglitter.on && { starglitter: shareableStarglitter(plan) })
		},
		...(plan.settings.counter2Win !== null && {
			settings: { counter2Win: plan.settings.counter2Win }
		})
	};
}

/** Starglitter mode, with the Event pools only when they are set, so a link follows the defaults. */
function shareableStarglitter(plan: UiPlan): unknown {
	const { pool, ...rest } = plan.budget.starglitter;
	return { ...rest, ...(pool && { pool }) };
}

function toBase64Url(bytes: Uint8Array): string {
	let bin = '';
	for (const b of bytes) bin += String.fromCharCode(b);
	return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
	const b64 = s.replace(/-/g, '+').replace(/_/g, '/');
	const bin = atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4));
	return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

export function encodeShare(plan: UiPlan): string {
	return toBase64Url(new TextEncoder().encode(JSON.stringify(shareable(plan))));
}

/**
 * The shared plan, with local preferences (`keep`) carried over; null when the payload is not a
 * plan at all.
 */
export function decodeShare(payload: string, keep: UiPlan): UiPlan | null {
	let raw: unknown;
	try {
		raw = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(fromBase64Url(payload)));
	} catch {
		return null;
	}
	if (
		typeof raw !== 'object' ||
		raw === null ||
		!Array.isArray((raw as { objectives?: unknown }).objectives)
	)
		return null;
	const plan = sanitizePlan(raw);
	plan.settings.precision = keep.settings.precision;
	plan.history = structuredClone(keep.history);
	if (plan.budget.mode === 'pulls') plan.budget.currency = structuredClone(keep.budget.currency);
	// A link without Starglitter mode doesn't carry its slider and pools: the reader's stay, off.
	if (!plan.budget.starglitter.on)
		plan.budget.starglitter = { ...structuredClone(keep.budget.starglitter), on: false };
	return plan;
}

/**
 * The payload from a location hash such as `#p=…`, or null when there is none. It is returned even
 * when malformed (a link cut short or mangled in transit), so the app can say it couldn't read it;
 * `decodeShare` rejects it.
 */
export function shareFromHash(hash: string): string | null {
	const params = new URLSearchParams(hash.replace(/^#/, ''));
	return params.get(SHARE_PARAM) || null;
}

export function shareUrl(base: string, plan: UiPlan): string {
	return `${base.replace(/#.*$/, '')}#${SHARE_PARAM}=${encodeShare(plan)}`;
}

/** Same plan for sharing purposes (ignores local preferences). */
export function samePlan(a: UiPlan, b: UiPlan): boolean {
	return JSON.stringify(shareable(a)) === JSON.stringify(shareable(b));
}
