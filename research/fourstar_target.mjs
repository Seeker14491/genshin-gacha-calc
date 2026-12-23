// Pulling until a 4★ target is met, alone or with a 5★ on the same card (PLAN.md §1.9, §2.13).
//
// 1. A target alone: pulls to K copies of one featured 4★ (Event Wishes) or one listed 4★ (Chronicled).
// 2. How far a target's curve runs: it never reaches 100%, so a DP has to stop somewhere.
// 3. A 5★ and a target on one card, and the 5★ state it leaves the next card.
// 4. A phase: the target on its first card or its last.
// 5. Copies an earlier card on another wish gives the target.
// 6. "In pulls after it": the next card started from the mix of states the target can be met in.
// 7. Off-banner 4★s as targets, from long-run rates.
//
// The DP is pull by pull over (copies so far, outcome row, 5★ pity, 4★ pity, 4★ guarantee). Mechanics as
// in PLAN.md §1.1–§1.5 and sim/reference.ts: P(5★) = r₅(p₅ + 1); otherwise P(4★) = r₄(p₄ + 1). A 5★
// blocks the 4★, but 4★ pity still advances. p₄ ≥ hard behaves like p₄ = hard, so p₄ runs 0 … hard.
// Everything starts from 5★ pity 0, 4★ pity 0, no guarantees and counter 1. Simulations share no code
// with the DP but the rates. Standalone, no dependencies: node fourstar_target.mjs
// Output in results/fourstar_target.txt. Timings depend on the machine.

const WISH = {
	character: {
		r5: (k) => (k >= 90 ? 1 : Math.min(1, 0.006 + 0.06 * Math.max(0, k - 73))),
		h5: 90,
		r4: (k) => (k >= 10 ? 1 : k >= 9 ? 0.561 : 0.051),
		h4: 10,
		feat: 0.5
	},
	weapon: {
		r5: (k) => (k >= 80 ? 1 : Math.min(1, 0.007 + 0.07 * Math.max(0, k - 62))),
		h5: 80,
		r4: (k) => (k >= 9 ? 1 : k >= 8 ? 0.66 : 0.06),
		h4: 9,
		feat: 0.75
	}
};
// The Chronicled Wish has the character rates and no featured 4★s: every 4★ is off-banner.
WISH.chronicled = { ...WISH.character, feat: 0 };

/** Shares of one item among its wish's featured (f) and off-banner (o) 4★s (§1.8, pools as of 7.2). */
const SHARE = {
	character: { f: 1 / 3, o: 0 },
	weapon: { f: 1 / 5, o: 0 },
	/** One of n listed 4★s of one type on a Chronicled Wish, which gives characters half of the time. */
	listed: (n) => ({ f: 0, o: 0.5 / n }),
	/** A standard weapon on the character banner: 28.4 of 33.5 off-banner 4★s are weapons, 18 of them. */
	standardWeapon: { f: 0, o: (1 - 5.1 / 33.5) / 18 },
	/** A character on the weapon banner: 18.4 of 20.1 off-banner 4★s are characters, 49 of them. */
	offCharacter: { f: 0, o: 18.4 / 20.1 / 49 }
};

// -- Outcomes of one 5★ -------------------------------------------------------------------------

/** Character Event: [probability, featured?, guarantee, counter] after a 5★ at (g, c). */
const R = [0.00018, 0.00018, 0.0897, 1];
function characterOutcomes(g, c) {
	if (g) return [[1, 1, 0, c]];
	if (c === 3) return [[1, 1, 0, 1]];
	return [
		[0.5, 1, 0, Math.max(c - 1, 0)],
		[0.5 * R[c], 1, 0, 1],
		[0.5 * (1 - R[c]), 0, 1, c + 1]
	];
}

/** Rows of a character card wanting `need` copies: (still needed, g, c), jumps, and which are done. */
function characterRows(need) {
	const ids = new Map();
	const rows = [];
	const id = (r, g, c) => {
		const key = `${r},${g},${c}`;
		if (!ids.has(key)) {
			ids.set(key, rows.length);
			rows.push({ r, g, c });
		}
		return ids.get(key);
	};
	id(need, 0, 1);
	const jumps = [];
	for (let i = 0; i < rows.length; i++) {
		const { r, g, c } = rows[i];
		jumps[i] = characterOutcomes(g, c).map(([p, won, g2, c2]) => [
			p,
			id(r - (won && r > 0 ? 1 : 0), g2, c2)
		]);
	}
	return { rows, jumps, done: rows.map((x) => x.r === 0) };
}

/** Rows of a one-weapon card: a copy takes one 5★ (37.5%) or two, the second by its Fate Point. */
function weaponRows(need) {
	const rows = [];
	const jumps = [];
	for (let r = need; r > 0; r--) {
		const i = rows.length;
		rows.push({ r, fp: 0 }, { r, fp: 1 });
		jumps.push(
			[
				[0.375, i + 2],
				[0.625, i + 1]
			],
			[[1, i + 2]]
		);
	}
	rows.push({ r: 0, fp: 0 });
	jumps.push([]);
	return { rows, jumps, done: rows.map((x) => x.r === 0) };
}

/** A Chronicled card for one 5★: half of the time, else by its Fate Point. */
const chronicledRows = {
	rows: [{ r: 1, fp: 0 }, { r: 1, fp: 1 }, { r: 0 }],
	jumps: [
		[
			[0.5, 2],
			[0.5, 1]
		],
		[[1, 2]],
		[]
	],
	done: [false, false, true]
};

/** No 5★ wanted, and nothing later cares what they were. */
const noFive = { rows: [{}], jumps: [[[1, 0]]], done: [true] };

// -- The DP -------------------------------------------------------------------------------------

/**
 * Pulls until the card's 5★ part is done and K copies are there. `until: 'five'` stops at the 5★ part
 * instead and splits the stop by copies so far, capped at K.
 * Returns T[l] (or T[k][l]), hit[j][l] (copy j comes at pull l), the mass still pulling at `H`, the
 * end state ends[l][row, 5★ pity] when asked for, and the 4★s given by kind.
 */
function run({ wish, card, K, share, H, until = 'both', keepEnds = false }) {
	const w = WISH[wish];
	const { jumps, done } = card;
	const N = jumps.length;
	const P5 = w.h5;
	const S4 = (w.h4 + 1) * 2;
	const five = until === 'five';
	const layers = five || done.some((d) => !d) ? K + 1 : K;
	const layer = N * P5 * S4;
	let cur = new Float64Array(layers * layer);
	let nxt = new Float64Array(layers * layer);
	cur[0] = 1;
	const q5 = Array.from({ length: P5 }, (_, p) => w.r5(p + 1));
	const q4 = Array.from({ length: w.h4 + 1 }, (_, p) => w.r4(p + 1));
	const T = five
		? Array.from({ length: K + 1 }, () => new Float64Array(H + 1))
		: new Float64Array(H + 1);
	const hit = Array.from({ length: K + 1 }, () => new Float64Array(H + 1));
	const ends = keepEnds ? new Float64Array((H + 1) * N * P5) : null;
	const gave = { f: 0, o: 0 };
	for (let l = 1; l <= H; l++) {
		nxt.fill(0);
		const pMax = Math.min(P5 - 1, l - 1);
		for (let k = 0; k < layers; k++) {
			for (let i = 0; i < N; i++) {
				if (done[i] && (five || k === K)) continue;
				const J = jumps[i];
				for (let p5 = 0; p5 <= pMax; p5++) {
					const at = k * layer + (i * P5 + p5) * S4;
					const q = q5[p5];
					for (let s = 0; s < S4; s++) {
						const m = cur[at + s];
						if (m === 0) continue;
						const p4 = s >> 1;
						const g4 = s & 1;
						const up = Math.min(p4 + 1, w.h4) * 2 + g4;
						for (const [p, j] of J) {
							const x = m * q * p;
							if (done[j] && five) T[k][l] += x;
							else if (done[j] && k === K) {
								T[l] += x;
								if (ends) ends[(l * N + j) * P5] += x;
							} else nxt[k * layer + j * P5 * S4 + up] += x;
						}
						if (q >= 1) continue;
						const v = m * (1 - q);
						const four = v * q4[p4];
						const f = four * (g4 ? 1 : w.feat);
						const o = four - f;
						// Without featured 4★s there is no guarantee to win.
						const lost = w.feat ? 1 : 0;
						const d = at + S4;
						nxt[d + up] += v - four;
						gave.f += f;
						gave.o += o;
						const gotF = f * share.f;
						const gotO = o * share.o;
						if (k === K) {
							nxt[d] += f;
							nxt[d + lost] += o;
							continue;
						}
						nxt[d] += f - gotF;
						nxt[d + lost] += o - gotO;
						hit[k + 1][l] += gotF + gotO;
						if (k + 1 === K && done[i] && !five) {
							T[l] += gotF + gotO;
							if (ends) ends[(l * N + i) * P5 + p5 + 1] += gotF + gotO;
						} else {
							nxt[d + layer] += gotF;
							nxt[d + layer + lost] += gotO;
						}
					}
				}
			}
		}
		[cur, nxt] = [nxt, cur];
	}
	let left = 0;
	for (const m of cur) left += m;
	return { T, hit, ends, left, gave };
}

/** The next featured 5★ character, from end states joined at the pull they came at. `h` pulls more. */
function nextC0(card, ends, H, h, { reset = false } = {}) {
	const P5 = 90;
	const N = card.rows.length;
	let x = new Float64Array(P5 * 8);
	const out = new Float64Array(H + h + 1);
	for (let l = 0; l <= H + h; l++) {
		if (l <= H) {
			for (let i = 0; i < N; i++) {
				const { g, c } = card.rows[i];
				for (let p = 0; p < P5; p++) {
					const m = ends[(l * N + i) * P5 + p];
					if (m) x[reset ? c : p * 8 + g * 4 + c] += m;
				}
			}
		}
		if (l === H + h) break;
		const y = new Float64Array(P5 * 8);
		for (let p = 0; p < P5; p++) {
			const q = WISH.character.r5(p + 1);
			for (let s = 0; s < 8; s++) {
				const m = x[p * 8 + s];
				if (m === 0) continue;
				for (const [pr, won, g2, c2] of characterOutcomes(s >> 2, s & 3)) {
					if (won) out[l + 1] += m * q * pr;
					else y[g2 * 4 + c2] += m * q * pr;
				}
				if (q < 1) y[(p + 1) * 8 + s] += m * (1 - q);
			}
		}
		x = y;
	}
	return out;
}

const mean = (T) => T.reduce((a, x, i) => a + x * i, 0);
const within = (T, n) => T.subarray(0, n + 1).reduce((a, x) => a + x, 0);
const pct = (p) => `${(100 * p).toFixed(2)}%`;
function quantile(T, q) {
	let s = 0;
	for (let i = 0; i < T.length; i++) if ((s += T[i]) >= q) return i;
	return null;
}
/** First pull count from which less than `eps` is still pulling, summed from the far end. */
function below({ T, left }, eps) {
	if (left >= eps) return null;
	let t = left;
	for (let i = T.length - 1; i >= 0; i--) {
		t += T[i];
		if (t >= eps) return i;
	}
	return 0;
}

// -- Simulation ---------------------------------------------------------------------------------

function rng(seed) {
	let s = seed;
	return () => {
		s = (s + 0x6d2b79f5) | 0;
		let x = Math.imul(s ^ (s >>> 15), 1 | s);
		x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
		return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
	};
}

/** One account's pulls on one wish. `pull()` gives 5, 4 or 3, then `featured` says which kind. */
function account(wish, random) {
	const w = WISH[wish];
	let p5 = 0;
	let p4 = 0;
	let g5 = false;
	let g4 = false;
	let counter = 1;
	const a = { featured: false, pull };
	function pull() {
		p5++;
		p4++;
		if (random() < w.r5(p5)) {
			p5 = 0;
			if (g5) {
				g5 = false;
				a.featured = true;
			} else if (counter < 3 && random() < 0.5) {
				counter = Math.max(counter - 1, 0);
				a.featured = true;
			} else if (counter === 3 || random() < R[counter]) {
				counter = 1;
				a.featured = true;
			} else {
				counter++;
				g5 = true;
				a.featured = false;
			}
			return 5;
		}
		if (random() < w.r4(p4)) {
			p4 = 0;
			a.featured = g4 || random() < w.feat;
			g4 = !a.featured;
			return 4;
		}
		return 3;
	}
	return a;
}

function stats() {
	let n = 0;
	let sum = 0;
	let sq = 0;
	const at = new Map();
	return {
		add(x) {
			n++;
			sum += x;
			sq += x * x;
			for (const [k, c] of at) if (x <= k) at.set(k, c + 1);
		},
		watch(...ks) {
			for (const k of ks) at.set(k, 0);
			return this;
		},
		mean: (d = 1) =>
			`${(sum / n).toFixed(d)} ± ${Math.sqrt((sq / n - (sum / n) ** 2) / n).toFixed(d)}`,
		within(k) {
			const p = at.get(k) / n;
			return `${pct(p)} ± ${(100 * Math.sqrt((p * (1 - p)) / n)).toFixed(2)}`;
		}
	};
}

// -- 1 and 2 ------------------------------------------------------------------------------------

const started = performance.now();
console.log('1. A 4★ target alone: pulls to the last copy');
console.log(`${''.padEnd(46)}   mean   50%   90%   99%  99.9%`);
const alone = (wish, K, share, H) => run({ wish, card: noFive, K, share, H });
const TARGETS = [
	['Featured character, first copy', 'character', 1, SHARE.character, 1000],
	['Featured character, C6 (7 copies)', 'character', 7, SHARE.character, 1900],
	['Featured weapon, first copy', 'weapon', 1, SHARE.weapon, 1300],
	['Featured weapon, R5 (5 copies)', 'weapon', 5, SHARE.weapon, 2300],
	['Chronicled, 1 of 4 characters, first copy', 'chronicled', 1, SHARE.listed(4), 1900],
	['Chronicled, 1 of 4 characters, C6', 'chronicled', 7, SHARE.listed(4), 3600],
	['Chronicled, 1 of 23 weapons, first copy', 'chronicled', 1, SHARE.listed(23), 10000]
];
const cuts = [];
for (const [name, wish, K, share, H] of TARGETS) {
	const r = alone(wish, K, share, H);
	const q = [0.5, 0.9, 0.99, 0.999].map((x) => String(quantile(r.T, x)).padStart(5));
	console.log(`   ${name.padEnd(43)} ${mean(r.T).toFixed(1).padStart(6)} ${q.join(' ')}`);
	cuts.push([name, r, H]);
}

console.log('\n2. Pulls until less than 1e-18 is still pulling, stopping at 10,000');
for (const [name, wish, K, share] of [
	['Chronicled, 1 of 23 weapons, R5', 'chronicled', 5, SHARE.listed(23)],
	['Chronicled, 1 of 50 characters, first copy', 'chronicled', 1, SHARE.listed(50)],
	['Chronicled, 1 of 50 characters, C6', 'chronicled', 7, SHARE.listed(50)]
])
	cuts.push([name, alone(wish, K, share, 10000), 10000]);
for (const [name, r, H] of cuts) {
	const at = below(r, 1e-18);
	console.log(
		`   ${name.padEnd(43)} ${at === null ? `${r.left.toExponential(2)} still pulling at ${H}` : at}`
	);
}
{
	// The tail is not one exponential yet: continue C6's by its ratio at 1,700.
	const { T, left } = alone('character', 7, SHARE.character, 2600);
	const sf = new Float64Array(2601);
	for (let i = 2600, t = left; i >= 0; t += T[i--]) sf[i] = t;
	const ratio = sf[1700] / sf[1699];
	console.log(
		`   Featured C6 continued from 1,700 to 2,500 by one ratio: ${(
			(sf[1700] * ratio ** 800) /
			sf[2500]
		).toFixed(2)} times the exact chance of still pulling`
	);
}

// -- 3 ------------------------------------------------------------------------------------------

const SIMS = 300_000;
console.log('\n3. A character C0 and a featured 4★ to C6 on one card, then another C0');
const H = 1700;
const c0 = characterRows(1);
const both = run({
	wish: 'character',
	card: c0,
	K: 7,
	share: SHARE.character,
	H,
	keepEnds: true
});
const carried = nextC0(c0, both.ends, H, 200);
const reset = nextC0(c0, both.ends, H, 200, { reset: true });
const card = stats();
const plan = stats().watch(300);
const after = stats().watch(60);
{
	const random = rng(12345);
	for (let i = 0; i < SIMS; i++) {
		const a = account('character', random);
		let n = 0;
		let five = 0;
		let copies = 0;
		while (!five || copies < 7) {
			n++;
			const x = a.pull();
			if (x === 5 && a.featured) five++;
			else if (x === 4 && a.featured && random() * 3 < 1) copies++;
		}
		card.add(n);
		let m = 1;
		while (a.pull() !== 5 || !a.featured) m++;
		plan.add(n + m);
		after.add(m);
	}
}
console.log(`   the card done:           ${mean(both.T).toFixed(1)} (simulated ${card.mean()})`);
console.log(`   the next C0 done:        ${mean(carried).toFixed(1)} (simulated ${plan.mean()})`);
console.log(`   … from pity 0, no guarantee instead: ${mean(reset).toFixed(1)}`);

// -- 4 ------------------------------------------------------------------------------------------

console.log('\n4. C0 and C0 on one phase, and C6 of a 4★ both cards feature');
const last = run({
	wish: 'character',
	card: characterRows(2),
	K: 7,
	share: SHARE.character,
	H
});
for (const [name, T, sim] of [
	['target on the first card', carried, ` (simulated ${plan.within(300)})`],
	['target on the last card', last.T, '']
])
	console.log(
		`   ${name.padEnd(26)} mean ${mean(T).toFixed(1)}, within 300 ${pct(within(T, 300))}${sim}`
	);

// -- 5 ------------------------------------------------------------------------------------------

console.log('\n5. Copies of one 4★ from an earlier card on another wish, on average');
const gift = (name, wish, rows, share, h) => {
	const { gave } = run({ wish, card: rows, K: 0, share, H: h, until: 'five' });
	console.log(`   ${name.padEnd(43)} ${(gave.f * share.f + gave.o * share.o).toFixed(2)}`);
};
gift('Character C0, a standard 4★ weapon', 'character', c0, SHARE.standardWeapon, 180);
gift('Character C6, a standard 4★ weapon', 'character', characterRows(7), SHARE.standardWeapon, 1080);
gift('Weapon R5, a 4★ character', 'weapon', weaponRows(5), SHARE.offCharacter, 800);
gift('Chronicled C0, 1 of 4 listed characters', 'chronicled', chronicledRows, SHARE.listed(4), 180);
gift('Chronicled C0, 1 of 23 listed weapons', 'chronicled', chronicledRows, SHARE.listed(23), 180);

{
	const K = 5;
	const L = 1080;
	const h = 2200;
	const earlier = run({
		wish: 'character',
		card: characterRows(7),
		K,
		share: SHARE.standardWeapon,
		H: L,
		until: 'five'
	});
	const { hit } = alone('weapon', K, SHARE.weapon, h);
	const combine = (count) => {
		const T = new Float64Array(L + h + 1);
		for (let z = 0; z <= K; z++) {
			const need = count ? K - z : K;
			earlier.T[z].forEach((m, v) => {
				if (m === 0) return;
				if (need === 0) T[v] += m;
				else for (let t = 1; t <= h; t++) T[v + t] += m * hit[need][t];
			});
		}
		return T;
	};
	const sim = stats().watch(800, 1000);
	const random = rng(777);
	for (let i = 0; i < 100_000; i++) {
		let n = 0;
		let copies = 0;
		let a = account('character', random);
		for (let five = 0; five < 7; ) {
			n++;
			const x = a.pull();
			if (x === 5 && a.featured) five++;
			else if (x === 4 && !a.featured && random() < SHARE.standardWeapon.o) copies++;
		}
		a = account('weapon', random);
		while (copies < K) {
			n++;
			if (a.pull() === 4 && a.featured && random() * 5 < 1) copies++;
		}
		sim.add(n);
	}
	console.log('   Character C6, then the weapon wish to R5 of a featured standard 4★ weapon:');
	for (const [name, T] of [
		['counting the earlier copies', combine(true)],
		['ignoring them', combine(false)]
	])
		console.log(
			`     ${name.padEnd(28)} mean ${mean(T).toFixed(1)}, within 800 ${pct(within(T, 800))}, within 1,000 ${pct(within(T, 1000))}`
		);
	console.log(
		`     ${'simulated'.padEnd(28)} mean ${sim.mean()}, within 800 ${sim.within(800)}, within 1,000 ${sim.within(1000)}`
	);
}

// -- 6 ------------------------------------------------------------------------------------------

console.log('\n6. "In pulls after it": from the target of section 3 to the next C0');
{
	const N = c0.rows.length * 90;
	const pooled = new Float64Array(N);
	both.ends.forEach((m, i) => (pooled[i % N] += m));
	const T = nextC0(c0, pooled, 0, 200);
	console.log(
		`   mean ${mean(T).toFixed(2)}, within 60 ${pct(within(T, 60))} (simulated ${after.mean(2)}, ${after.within(60)})`
	);
}

// -- 7 ------------------------------------------------------------------------------------------

console.log('\n7. An off-banner 4★ character as a target: pulls per copy in the long run');
for (const [name, wish, o] of [
	['Character Event (15% characters, 46 of them)', 'character', 5.1 / 33.5 / 46],
	['Weapon Event (92% characters, 49 of them)', 'weapon', SHARE.offCharacter.o]
]) {
	const { gave } = run({ wish, card: noFive, K: 1, share: { f: 0, o: 0 }, H: 20000 });
	console.log(`   ${name.padEnd(46)} ${Math.round(20000 / (gave.o * o))}`);
}
console.log(`\n${SIMS.toLocaleString('en')} simulated runs in sections 3, 4 and 6; 100,000 in 5.`);
console.error(`${((performance.now() - started) / 1000).toFixed(0)} s`);
