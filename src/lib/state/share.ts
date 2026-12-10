// Share links (PLAN.md §4.4): the plan as compact JSON → base64url in the URL hash, so the app
// never needs a server. Display settings and the counter helper's history stay local, and so do
// the settings the shared plan doesn't use: the starting state of a banner without an objective, a
// budget card's currency amounts in pulls mode and its pull count in currency mode, the label of a
// lone card, the Starglitter slider with Starglitter mode off, the 4★ starts without a tracked 4★,
// and the Event pools with neither. The counter-2 setting and the Event pools are included only when
// set, so a link made with the defaults follows future recalibrations and new characters, and a
// character card's phase link only when on, so links made before it existed read the same.
import { pullsOn, sanitizePlan, type UiPlan } from './schema';

const BANNERS = ['character', 'weapon', 'chronicled'] as const;

export const SHARE_PARAM = 'p';

/** Everything that defines the plan, without local preferences. */
function shareable(plan: UiPlan): unknown {
	const tracked = plan.fourStars.length > 0;
	const start = Object.fromEntries(
		BANNERS.filter((b) => pullsOn(plan, b)).map((b) => {
			const { fourStar, ...rest } = plan.start[b];
			return [b, { ...rest, ...(tracked && { fourStar }) }];
		})
	);
	return {
		v: plan.v,
		start,
		objectives: plan.objectives.map((o) => {
			if (o.kind === 'character') {
				const { samePhase, ...rest } = o;
				return { ...rest, ...(samePhase && { samePhase }) };
			}
			if (o.kind !== 'weapon') return o;
			const { secondary, ...rest } = o;
			return { ...rest, ...(secondary && { secondary }) };
		}),
		budget: {
			parts: plan.budget.parts.map((p, _, parts) => ({
				...(parts.length > 1 && p.label && { label: p.label }),
				...(!p.on && { on: false }),
				...(p.mode === 'pulls'
					? { mode: 'pulls', pulls: p.pulls }
					: { mode: 'currency', currency: p.currency })
			})),
			...(plan.budget.starglitter.on && { starglitter: plan.budget.starglitter })
		},
		...(tracked && { fourStars: plan.fourStars }),
		...(plan.pools && (tracked || plan.budget.starglitter.on) && { pools: plan.pools }),
		...(plan.settings.counter2Win !== null && {
			settings: { counter2Win: plan.settings.counter2Win }
		})
	};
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
	plan.settings.allStarts = keep.settings.allStarts;
	plan.history = structuredClone(keep.history);
	// A card's other mode stays the reader's, card by card.
	plan.budget.parts.forEach((p, i) => {
		const kept = keep.budget.parts[i];
		if (!kept) return;
		if (p.mode === 'pulls') p.currency = structuredClone(kept.currency);
		else p.pulls = kept.pulls;
	});
	// What a link leaves out because it doesn't use it stays the reader's: the starting state of the
	// other banners, the 4★ starts, the slider (off) and the pools.
	for (const b of BANNERS) {
		const kept = structuredClone(keep.start[b]);
		if (!pullsOn(plan, b)) Object.assign(plan.start[b], kept);
		else if (!plan.fourStars.length) Object.assign(plan.start[b], { fourStar: kept.fourStar });
	}
	if (!plan.budget.starglitter.on)
		plan.budget.starglitter = { ...structuredClone(keep.budget.starglitter), on: false };
	if (!plan.fourStars.length && !plan.budget.starglitter.on)
		plan.pools = structuredClone(keep.pools);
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
