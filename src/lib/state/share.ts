// Share links (PLAN.md §4.4): the plan as compact JSON → base64url in the URL hash, so the app
// never needs a server. Display settings and the counter helper's history stay local, and so do
// the settings the shared plan doesn't use: the starting state of a banner without an objective, a
// budget card's currency amounts in pulls mode and its pull count in currency mode, the label of a
// lone card, the slider and featured levels with Starglitter off, and 4★ starts and Event pools
// without Starglitter or tracked 4★s. The counter-2 setting and Event pools are included only when
// set, so a link made with the defaults follows future recalibrations and new characters; a tracked
// 4★ weapon's copies only when not the usual 5; and a card joined to the phase above says so only
// when it is, so links made before phases read the same. So do a 4★ target and a card that wants only
// its targets. A tracked 4★ weapon always says whether it is limited, which `sanitizePlan` otherwise
// reads off its roles.
import { COPY_CAP } from '#lib/engine/index.js';
import { characterPhaseLinks, phasesRead, pullsOn, sanitizePlan, type UiPlan } from './schema';

const BANNERS = ['character', 'weapon', 'chronicled'] as const;

export const SHARE_PARAM = 'p';

/** Everything that defines the plan, without local preferences. */
function shareable(plan: UiPlan): unknown {
	const tracked = plan.fourStars.length > 0;
	const sg = plan.budget.starglitter.on;
	const links = characterPhaseLinks(plan.objectives);
	const start = Object.fromEntries(
		BANNERS.filter((b) => pullsOn(plan, b)).map((b) => {
			const { fourStar, ...rest } = plan.start[b];
			return [b, { ...rest, ...((sg || tracked) && fourStar.known && { fourStar }) }];
		})
	);
	return {
		v: plan.v,
		start,
		objectives: plan.objectives.map(({ phaseJoined, fiveStar, ...o }, i) => {
			const joined = {
				...(phaseJoined && { phaseJoined }),
				...(fiveStar === false && { fiveStar })
			};
			if (o.kind === 'character') {
				const { featured4, ...rest } = o;
				return { ...rest, ...(sg && links[i] < 0 && featured4 && { featured4 }), ...joined };
			}
			if (o.kind !== 'weapon') return { ...o, ...joined };
			const { secondary, ...rest } = o;
			return { ...rest, ...(secondary && { secondary }), ...joined };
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
		...(tracked && {
			fourStars: plan.fourStars.map(({ copies, limited, goal, ...f }) => ({
				...f,
				...(f.type === 'weapon' && { limited }),
				...(f.type === 'weapon' && copies !== COPY_CAP.weapon && { copies }),
				...(goal && { goal: { on: goal.on, current: goal.current, target: goal.target } })
			}))
		}),
		...(plan.pools && (tracked || sg) && { pools: plan.pools }),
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
	// A card's hidden levels stay local even when opening our own link. An active
	// card without levels in the link must use the sender's slider.
	const links = characterPhaseLinks(plan.objectives);
	plan.objectives.forEach((o, i) => {
		if (o.kind !== 'character' || (plan.budget.starglitter.on && links[i] < 0)) return;
		const local = keep.objectives.find((x) => x.id === o.id);
		if (local?.kind === 'character' && local.featured4) o.featured4 = [...local.featured4];
	});
	// What a link leaves out because it doesn't use it stays the reader's: the starting state of the
	// other banners, the 4★ starts, the slider (off) and the pools.
	for (const b of BANNERS) {
		const kept = structuredClone(keep.start[b]);
		if (!pullsOn(plan, b)) Object.assign(plan.start[b], kept);
		else if (!phasesRead(plan) || (!plan.start[b].fourStar.known && !kept.fourStar.known))
			Object.assign(plan.start[b], { fourStar: kept.fourStar });
	}
	if (!plan.budget.starglitter.on)
		plan.budget.starglitter = { ...structuredClone(keep.budget.starglitter), on: false };
	if (!phasesRead(plan)) plan.pools = structuredClone(keep.pools);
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
