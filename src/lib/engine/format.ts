// Probability display rules (PLAN.md §3). "0%" and "100%" appear only for exact results. Every
// other value is rendered from whichever of p or q is smaller, so near-certain values are built from
// q and never round up to 100%.
import type { Prob } from './dist/prob';

/** Decimal places, or 'full' for significant figures. */
export type Precision = 0 | 1 | 2 | 'full';

export interface FormattedProb {
	text: string;
	badge: 'impossible' | 'guaranteed' | null;
	/** Longer explanation for a tooltip, when there is more to say. */
	detail: string | null;
}

export interface SupportInfo {
	possibleFrom: number;
	/** Infinity without a guarantee; `end` is then the last count worked out. */
	guaranteedFrom: number;
	end?: number;
	/** Budget unit; 'fates' in Starglitter mode, where "guaranteed" uses worst-case Starglitter. */
	unit?: 'pulls' | 'fates';
}

const FULL_SIG = 4;
const FULL_MAX_DECIMALS = 15;
/** Below this percentage, 'full' mode switches to scientific notation. */
const FULL_SCI_BELOW = 1e-6;
const THIN = ' ';

export function formatProb(
	prob: Prob,
	precision: Precision = 2,
	support?: SupportInfo
): FormattedProb {
	const unit = support?.unit ?? 'pulls';
	if (prob.exact === 'zero') {
		return {
			text: '0%',
			badge: 'impossible',
			detail: support
				? `Possible from ${support.possibleFrom.toLocaleString('en-US')} ${unit}`
				: null
		};
	}
	if (prob.exact === 'one') {
		return {
			text: '100%',
			badge: 'guaranteed',
			detail: support
				? `Guaranteed from ${support.guaranteedFrom.toLocaleString('en-US')} ${unit}${unit === 'fates' ? ', even with the least Starglitter' : ''}`
				: null
		};
	}
	if (prob.bound) return formatBound(prob, precision, support, unit);
	const { p, q, floor } = prob;
	if (floor && Math.min(p, q) < floor) {
		const pct = floor * 100;
		const detail = `The Starglitter model does not resolve values below ${sci(pct, 1)}${THIN}%`;
		if (precision !== 'full') {
			const text = p <= q ? formatSmall(p * 100, precision) : formatNearOne(q * 100, precision);
			return { text, badge: null, detail };
		}
		if (p <= q) return { text: `< ${sci(pct, 1)}${THIN}%`, badge: null, detail };
		// Nines claim 1 − P below a power of ten: the floor's, rounded up (floors can add up).
		const n = -Math.ceil(Math.log10(pct) - 1e-9);
		return { text: `> ${group(nines(n))}%`, badge: null, detail };
	}
	if (p <= q) {
		if (p <= 0)
			return prob.mayBeZero
				? { text: `< 10⁻³⁰⁰${THIN}%`, badge: null, detail: 'Below 10⁻³⁰⁰, or impossible' }
				: { text: '> 0%', badge: null, detail: 'Possible, but below 10⁻³⁰⁰' };
		return {
			text: formatSmall(p * 100, precision),
			badge: null,
			detail: smallDetail(p, precision)
		};
	}
	if (q <= 0)
		return {
			text: '< 100%',
			badge: null,
			detail: 'Not guaranteed; fails with probability below 10⁻³⁰⁰'
		};
	return {
		text: formatNearOne(q * 100, precision),
		badge: null,
		detail: nearOneDetail(q, precision)
	};
}

/**
 * A chance known only to be above p, or below it (`Prob.bound`): p rounded away from the chance, so
 * the text stays true.
 */
function formatBound(
	{ p, q, bound }: Prob,
	precision: Precision,
	support: SupportInfo | undefined,
	unit: string
): FormattedProb {
	const past = support?.end
		? `Not worked out past ${support.end.toLocaleString('en-US')} ${unit}`
		: null;
	const never = support?.guaranteedFrom === Infinity ? 'Never guaranteed' : null;
	const detail = [bound === 'above' ? never : null, past].filter(Boolean).join('. ') || null;
	const above = bound === 'above';
	// In the last digit shown, from the smaller side.
	const small = Math.min(p, q) * 100;
	const d =
		precision === 'full'
			? Math.min(FULL_MAX_DECIMALS, small > 0 ? decimalsFor(small) : FULL_MAX_DECIMALS)
			: precision;
	const scaled = small * 10 ** d;
	const down = above === p <= q;
	const units = BigInt(down ? Math.floor(scaled) : Math.max(1, Math.ceil(scaled)));
	const all = 100n * 10n ** BigInt(d);
	const n = p <= q ? units : all - units;
	const digits = n.toString().padStart(d + 1, '0');
	const text =
		n === 0n || n === all
			? n === 0n
				? '0'
				: '100'
			: d === 0
				? digits
				: `${digits.slice(0, -d)}.${digits.slice(-d)}`;
	return {
		text: `${above ? '>' : '<'} ${group(precision === 'full' ? trimZeros(text) : text)}%`,
		badge: null,
		detail
	};
}

/** A percentage x ∈ (0, 50] shown from the p side. */
function formatSmall(x: number, precision: Precision): string {
	if (precision === 'full') {
		if (x < FULL_SCI_BELOW) return `${sci(x, 2)}${THIN}%`;
		const d = decimalsFor(x);
		return `${group(roundToDecimals(x, d))}%`;
	}
	const units = Math.round(x * 10 ** precision);
	if (units === 0) return `< ${(10 ** -precision).toFixed(precision)}%`;
	return `${(units / 10 ** precision).toFixed(precision)}%`;
}

/** 100 − x for a percentage x ∈ (0, 50), shown from the q side with exact decimal arithmetic. */
function formatNearOne(x: number, precision: Precision): string {
	let d: number;
	if (precision === 'full') {
		d = decimalsFor(x);
		if (d > FULL_MAX_DECIMALS) return `> ${group(nines(FULL_MAX_DECIMALS))}%`;
	} else {
		d = precision;
	}
	const units = BigInt(Math.round(x * 10 ** d));
	if (units === 0n) return `> ${group(nines(d))}%`;
	const scaled = (100n * 10n ** BigInt(d) - units).toString();
	const text = d === 0 ? scaled : `${scaled.slice(0, -d)}.${scaled.slice(-d)}`;
	return `${group(precision === 'full' ? trimZeros(text) : text)}%`;
}

/** Decimal places that show FULL_SIG significant figures of x. */
function decimalsFor(x: number): number {
	return Math.max(0, FULL_SIG - 1 - Math.floor(Math.log10(x)));
}

function roundToDecimals(x: number, d: number): string {
	return trimZeros(x.toFixed(Math.min(d, 100)));
}

function trimZeros(s: string): string {
	return s.includes('.') ? s.replace(/\.?0+$/, '') : s;
}

/** "99.99…" with d nines after the decimal point. */
function nines(d: number): string {
	return d === 0 ? '99' : `99.${'9'.repeat(d)}`;
}

/** Groups fractional digits in threes with thin spaces: 99.999 999 82. */
function group(s: string): string {
	const dot = s.indexOf('.');
	if (dot < 0) return s;
	const frac = s.slice(dot + 1).replace(/(\d{3})(?=\d)/g, `$1${THIN}`);
	return `${s.slice(0, dot)}.${frac}`;
}

function smallDetail(p: number, precision: Precision): string | null {
	const pct = p * 100;
	const hidden = precision === 'full' ? false : Math.round(pct * 10 ** precision) === 0;
	if (!hidden && pct >= 0.01) return null;
	return `≈ ${sci(pct, 2)}${THIN}% (about 1 in ${oneIn(p)})`;
}

function nearOneDetail(q: number, precision: Precision): string | null {
	const pct = q * 100;
	const hidden =
		precision === 'full'
			? decimalsFor(pct) > FULL_MAX_DECIMALS
			: Math.round(pct * 10 ** precision) === 0;
	if (!hidden && pct >= 0.01) return null;
	return `Fails about 1 in ${oneIn(q)}`;
}

/** Short-scale names of 1000^k. */
const SCALE = [
	'',
	'thousand',
	'million',
	'billion',
	'trillion',
	'quadrillion',
	'quintillion',
	'sextillion',
	'septillion',
	'octillion',
	'nonillion',
	'decillion'
];

/**
 * X in "about 1 in X" for a chance p ∈ (0, 1], in words rather than scientific notation: "2,400",
 * then two significant figures, "12 billion". Past the decillions the names stack, as in "a billion
 * billion": 10⁴⁰ is "10 million decillion".
 */
export function oneIn(p: number): string {
	const x = 1 / p;
	if (x < 999_999.5) return Math.round(x).toLocaleString('en-US');
	// A subnormal p overflows 1/p: scaled up first, its power of ten added back.
	const shift = Number.isFinite(x) ? 0 : 300;
	const [mant, exp] = (1 / (p * 10 ** shift)).toExponential(1).split('e');
	const e = Number(exp) + shift;
	let k = Math.floor(e / 3);
	const lead = (Number(mant) * 10 ** (e - 3 * k)).toLocaleString('en-US', {
		maximumSignificantDigits: 2
	});
	let stack = '';
	for (; k >= SCALE.length; k -= SCALE.length - 1) stack += ` ${SCALE.at(-1)}`;
	return `${lead} ${SCALE[k]}${stack}`;
}

const SUP: Record<string, string> = {
	'-': '⁻',
	'0': '⁰',
	'1': '¹',
	'2': '²',
	'3': '³',
	'4': '⁴',
	'5': '⁵',
	'6': '⁶',
	'7': '⁷',
	'8': '⁸',
	'9': '⁹'
};

/** Scientific notation with `sig` significant figures: 3.2 × 10⁻¹⁸. */
export function sci(x: number, sig: number): string {
	const [mant, exp] = x.toExponential(sig - 1).split('e');
	const e = String(Number(exp));
	return `${mant} × 10${[...e].map((ch) => SUP[ch]).join('')}`;
}
