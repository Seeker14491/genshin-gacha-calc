// Expected copies of one featured 4★ while pulling for a 5★ objective (PLAN.md §1.8, §2.10).
//
// 1. Exact: a pull-by-pull DP over (5★s so far m, 5★ pity, 4★ pity, 4★ guarantee), weighted by the
//    outcome chain's P(objective still running after m 5★s). This is the method the app takes.
// 2. Shortcut: the long-run featured-item rate × E[pulls within N]. It can't see a known 4★ state.
//    From 5★ pity 0 with the 4★ state unknown it is exact at the objective's end (renewal–reward:
//    every 5★ interval then starts from ν), but not within N, and not from the 4★-only stationary
//    state, which it credits with 0.021 copies too many per character objective.
// 3. Renewal: the first 5★ interval exact, every later one starting from the long-run 4★ state right
//    after a 5★ (ν), independent of history. It is the cheap way to do it inside the existing composer.
// 4. The exact DP's cost by objective size.
//
// Mechanics as in PLAN.md §1.1–§1.5 and sim/reference.ts: P(5★) = r₅(p₅ + 1); otherwise
// P(4★) = r₄(p₄ + 1). A 5★ blocks the 4★, but 4★ pity still advances, so a due 4★ comes on a later pull.
// p₄ ≥ hard behaves like p₄ = hard (the next pull that is not a 5★ is a 4★), so p₄ runs 0 … hard.
// Each objective starts from pity 0 and counter 1 with no guarantee. "4★ unknown" is the app's prior:
// the joint chain's long run given the 5★ pity p, that is ν (the 4★ state right after a 5★) followed
// by p pulls without one. Starglitter mode's prior, the 4★-only chain's stationary state, is shown
// for comparison. Standalone, no dependencies: node fourstar_copies.mjs
// Output in results/fourstar_copies.txt. Timings depend on the machine.

const BANNERS = {
	character: {
		r5: (k) => (k >= 90 ? 1 : Math.min(1, 0.006 + 0.06 * Math.max(0, k - 73))),
		h5: 90,
		r4: (k) => (k >= 10 ? 1 : k >= 9 ? 0.561 : 0.051),
		h4: 10,
		feat: 0.5,
		items: 3
	},
	weapon: {
		r5: (k) => (k >= 80 ? 1 : Math.min(1, 0.007 + 0.07 * Math.max(0, k - 62))),
		h5: 80,
		r4: (k) => (k >= 9 ? 1 : k >= 8 ? 0.66 : 0.06),
		h4: 9,
		feat: 0.75,
		items: 5
	}
};

// -- Outcome chains: end[n] = P(the objective ends at its n-th 5★) ------------------------------

/** Character objective from no guarantee, counter 1 (OneBST counter model, default r₂). */
function characterEnd(copies) {
	const r = [0.00018, 0.00018, 0.0897];
	let mass = new Map([['0,0,1', 1]]);
	const end = [0];
	for (let n = 1; mass.size; n++) {
		end[n] = 0;
		const next = new Map();
		const add = (k, g, c, w) => {
			if (k === copies) end[n] += w;
			else next.set(`${k},${g},${c}`, (next.get(`${k},${g},${c}`) ?? 0) + w);
		};
		for (const [key, w] of mass) {
			const [k, g, c] = key.split(',').map(Number);
			if (g) add(k + 1, 0, c, w);
			else if (c === 3) add(k + 1, 0, 1, w);
			else {
				add(k + 1, 0, Math.max(c - 1, 0), w * 0.5);
				add(k + 1, 0, 1, w * 0.5 * r[c]);
				add(k, 1, c + 1, w * 0.5 * (1 - r[c]));
			}
		}
		mass = next;
	}
	return end;
}

/** One weapon without a Fate Point: each copy takes one 5★ (37.5%) or two. */
function weaponEnd(copies) {
	let d = [1];
	for (let c = 0; c < copies; c++) {
		const nd = new Array(d.length + 2).fill(0);
		d.forEach((w, n) => {
			nd[n + 1] += w * 0.375;
			nd[n + 2] += w * 0.625;
		});
		d = nd;
	}
	return d;
}

// -- 4★ states (index p₄·2 + g₄) -------------------------------------------------------------

const width = (b) => (BANNERS[b].h4 + 1) * 2;

function point(b, p4, g) {
	const s = new Float64Array(width(b));
	s[p4 * 2 + g] = 1;
	return s;
}

/** One pull that is not a 5★, on a distribution over the 4★ state. */
function step4(b, pi) {
	const { r4, h4, feat } = BANNERS[b];
	const nx = new Float64Array(pi.length);
	for (let k = 0; k <= h4; k++)
		for (let g = 0; g < 2; g++) {
			const m = pi[k * 2 + g];
			if (!m) continue;
			const r = r4(k + 1);
			if (r < 1) nx[Math.min(k + 1, h4) * 2 + g] += m * (1 - r);
			const pf = g ? 1 : feat;
			nx[0] += m * r * pf;
			nx[1] += m * r * (1 - pf);
		}
	return nx;
}

/** Stationary state of the 4★ chain alone (no 5★s): Starglitter mode's prior. */
function stationary4(b) {
	let pi = point(b, 0, 0);
	for (let it = 0; it < 3000; it++) pi = step4(b, pi);
	return pi;
}

/** The app's Unknown 4★ state at 5★ pity p: ν, then p pulls without a 5★. */
function prior(b, p) {
	let s = NU[b];
	for (let q = 0; q < p; q++) s = step4(b, s);
	return s;
}

// -- The joint DP -------------------------------------------------------------------------------

/**
 * From 5★ pity p50 and 4★ state sigma0, over L pulls with m < M: F[l·M + m] = P(m 5★s before pull
 * l, pull l is a featured 4★), A likewise for any 4★, S5 for a 5★. `after` is the 4★ state right
 * after the M-th 5★ (the mass the DP drops).
 */
function jointDP(b, p50, sigma0, M, L) {
	const { r5: r5f, h5, r4: r4f, h4, feat } = BANNERS[b];
	const P4 = h4 + 1,
		W = P4 * 2,
		S = h5 * W;
	const r5 = Float64Array.from({ length: h5 }, (_, p) => r5f(p + 1));
	const r4 = Float64Array.from({ length: P4 }, (_, k) => r4f(k + 1));
	let cur = new Float64Array(M * S),
		nx = new Float64Array(M * S);
	for (let i = 0; i < W; i++) cur[p50 * W + i] = sigma0[i];
	const F = new Float64Array((L + 1) * M),
		A = new Float64Array((L + 1) * M),
		S5 = new Float64Array((L + 1) * M),
		after = new Float64Array(W);
	let lo = 0;
	for (let l = 1; l <= L; l++) {
		nx.fill(0);
		const hi = Math.min(M - 1, l - 1);
		for (let m = lo; m <= hi; m++) {
			const base = m * S;
			let f = 0,
				a = 0,
				v = 0;
			for (let p5 = 0; p5 < h5; p5++) {
				const q5 = r5[p5],
					o = base + p5 * W;
				for (let p4 = 0; p4 < P4; p4++) {
					const q4 = r4[p4],
						p4n = p4 + 1 < P4 ? p4 + 1 : P4 - 1;
					for (let g = 0; g < 2; g++) {
						const w = cur[o + p4 * 2 + g];
						if (w === 0) continue;
						const w5 = w * q5;
						v += w5;
						if (m + 1 < M) nx[base + S + p4n * 2 + g] += w5;
						else after[p4n * 2 + g] += w5;
						if (q5 >= 1) continue;
						const wn = w - w5,
							w4 = wn * q4,
							pf = g ? 1 : feat;
						f += w4 * pf;
						a += w4;
						const o2 = base + (p5 + 1) * W;
						nx[o2] += w4 * pf;
						nx[o2 + 1] += w4 - w4 * pf;
						if (q4 < 1) nx[o2 + p4n * 2 + g] += wn - w4;
					}
				}
			}
			F[l * M + m] = f;
			A[l * M + m] = a;
			S5[l * M + m] = v;
		}
		// No mass is left at m = lo once more pulls have passed than (lo + 1) full intervals hold.
		while (lo < M - 1 && l > (lo + 1) * h5) lo++;
		[cur, nx] = [nx, cur];
	}
	return { F, A, S5, after };
}

/** One 5★ interval from pity p50: per-pull featured 4★ (and any 4★, 5★) mass, and the state after. */
function interval(b, p50, sigma0) {
	const h5 = BANNERS[b].h5;
	const { F, A, S5, after } = jointDP(b, p50, sigma0, 1, h5);
	return { feat: F, all: A, five: S5, after };
}

/** ν: the long-run 4★ state right after a 5★ (iterating whole intervals from pity 0). */
function nu(b) {
	let s = stationary4(b);
	for (let it = 0; it < 60; it++) s = interval(b, 0, s).after;
	return s;
}

/** Long-run rates per pull, 5★ collisions included, by renewal-reward over one interval from ν. */
function longRun(b) {
	const iv = interval(b, 0, NU[b]);
	let feat = 0,
		all = 0,
		mean = 0;
	for (let l = 1; l < iv.five.length; l++) {
		feat += iv.feat[l];
		all += iv.all[l];
		mean += l * iv.five[l];
	}
	return { feat: feat / mean, all: all / mean, five: 1 / mean };
}

const conv = (a, b) => {
	const c = new Float64Array(a.length + b.length - 1);
	for (let i = 0; i < a.length; i++) if (a[i]) for (let j = 0; j < b.length; j++) c[i + j] += a[i] * b[j];
	return c;
};

/** Cumulative E[copies of one featured item within N pulls], N = 0 … L, by the three methods. */
function methods(b, end, p50, s0) {
	const { h5, items } = BANNERS[b];
	const M = end.length;
	const L = h5 * (M - 1) + 5;
	const surv = end.map((_, m) => end.slice(m + 1).reduce((s, x) => s + x, 0)); // P(n_end > m)
	// exact
	const { F, S5 } = jointDP(b, p50, s0, M, L);
	const exact = new Float64Array(L + 1),
		shortcut = new Float64Array(L + 1),
		renewal = new Float64Array(L + 1);
	const rho = RATES[b].feat / items;
	let running = 1; // P(T ≥ l)
	for (let l = 1; l <= L; l++) {
		let x = 0,
			t = 0;
		for (let m = 0; m < M; m++) {
			x += surv[m] * F[l * M + m];
			t += S5[l * M + m] * (end[m + 1] ?? 0);
		}
		exact[l] = exact[l - 1] + x / items;
		shortcut[l] = shortcut[l - 1] + rho * running;
		running -= t;
	}
	// renewal
	const first = interval(b, p50, s0),
		later = interval(b, 0, NU[b]);
	const x = new Float64Array(L + h5 + 2);
	first.feat.forEach((v, l) => (x[l] += v));
	let Bn = first.five;
	for (let n = 1; n < M; n++) {
		if (n > 1) Bn = conv(Bn, later.five);
		if (!surv[n]) continue;
		const c = conv(Bn, later.feat);
		for (let l = 0; l < c.length && l < x.length; l++) x[l] += surv[n] * c[l];
	}
	for (let l = 1; l <= L; l++) renewal[l] = renewal[l - 1] + x[l] / items;
	return { exact, shortcut, renewal, L };
}

function largestGap(a, b) {
	let worst = 0,
		at = 0;
	for (let l = 1; l < a.length; l++)
		if (Math.abs(a[l] - b[l]) > Math.abs(worst)) {
			worst = a[l] - b[l];
			at = l;
		}
	return { worst, at };
}

// -- Report ------------------------------------------------------------------------------------

const NU = { character: nu('character'), weapon: nu('weapon') };
const RATES = { character: longRun('character'), weapon: longRun('weapon') };
const pct = (x, d = 3) => `${(x * 100).toFixed(d)}%`;

console.log('Long-run rates per pull, 5★ collisions included (engine convention (1 − r₅)·r₄):');
for (const b of ['character', 'weapon'])
	console.log(
		`  ${b.padEnd(9)} 4★ ${pct(RATES[b].all)}, featured 4★ ${pct(RATES[b].feat)}, one featured item ` +
			`${pct(RATES[b].feat / BANNERS[b].items)}, 5★ ${pct(RATES[b].five, 4)}`
	);

const unknown = { character: prior('character', 0), weapon: prior('weapon', 0) };
const CASES = [
	['character, not owned → C0, 4★ unknown', 'character', characterEnd(1), 0, unknown.character],
	['  the same, 4★-only stationary state', 'character', characterEnd(1), 0, stationary4('character')],
	['  the same, 4★ pity 9 + 4★ guarantee', 'character', characterEnd(1), 0, point('character', 9, 1)],
	['  the same, 4★ pity 0, no 4★ guarantee', 'character', characterEnd(1), 0, point('character', 0, 0)],
	['character C0 guaranteed, 5★ pity 80', 'character', [0, 1], 80, prior('character', 80)],
	['character → C2 (3 copies)', 'character', characterEnd(3), 0, unknown.character],
	['character → C6 (7 copies)', 'character', characterEnd(7), 0, unknown.character],
	['  the same, 4★-only stationary state', 'character', characterEnd(7), 0, stationary4('character')],
	['  the same, 4★ pity 0, no 4★ guarantee', 'character', characterEnd(7), 0, point('character', 0, 0)],
	['weapon R1', 'weapon', weaponEnd(1), 0, unknown.weapon],
	['  the same, 4★-only stationary state', 'weapon', weaponEnd(1), 0, stationary4('weapon')],
	['  the same, 4★ pity 8 + 4★ guarantee', 'weapon', weaponEnd(1), 0, point('weapon', 8, 1)],
	['weapon R5', 'weapon', weaponEnd(5), 0, unknown.weapon]
];

console.log('\nE[copies of one featured item] at plan end; largest gap to exact over every N (pulls):');
console.log(
	`  ${'objective'.padEnd(40)} ${'exact'.padStart(9)} ${'shortcut'.padStart(9)} ${'gap'.padStart(8)} ${'at N'.padStart(5)} ${'renewal gap'.padStart(12)} ${'at N'.padStart(5)}`
);
const marks = [];
for (const [label, b, end, p50, s0] of CASES) {
	const { exact, shortcut, renewal, L } = methods(b, end, p50, s0);
	const s = largestGap(shortcut, exact),
		r = largestGap(renewal, exact);
	console.log(
		`  ${label.padEnd(40)} ${exact[L].toFixed(6)} ${shortcut[L].toFixed(6)} ${s.worst.toFixed(4).padStart(8)} ${String(s.at).padStart(5)} ${r.worst.toExponential(2).padStart(12)} ${String(r.at).padStart(5)}`
	);
	if (label.startsWith('character, not') || label.includes('pity 9'))
		marks.push([label.trim(), exact, shortcut]);
}
console.log('\nBy N (exact / shortcut):');
for (const [label, exact, shortcut] of marks)
	console.log(
		`  ${label}: ` +
			[10, 30, 60, 90, 180].map((n) => `${n}: ${exact[n].toFixed(3)}/${shortcut[n].toFixed(3)}`).join('  ')
	);

console.log('\nExact DP cost (one banner, 4★ unknown; this machine):');
for (const [label, b, M, L] of [
	['character → C2 (M 6, 540 pulls)', 'character', 6, 540],
	['character → C6 (M 14, 1,260 pulls)', 'character', 14, 1260],
	['character C6 + C6 (M 28, 2,520 pulls)', 'character', 28, 2520],
	['weapon R5/R5 (M 20, 1,540 pulls)', 'weapon', 20, 1540],
	['weapon 2 × R5/R5 (M 40, 3,080 pulls)', 'weapon', 40, 3080]
]) {
	jointDP(b, 0, unknown[b], M, Math.min(L, 200)); // warm-up
	const t0 = performance.now();
	jointDP(b, 0, unknown[b], M, L);
	console.log(`  ${label.padEnd(40)} ${(performance.now() - t0).toFixed(0).padStart(5)} ms`);
}
