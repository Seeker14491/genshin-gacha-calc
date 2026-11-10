// 4★ refund tables Q_L against a direct simulation of the 4★ process with real ownership. Reports
// the mean and the worst cdf gap; the tables only need to be good enough for the plan-level budget.
import { describe, expect, test } from 'vitest';
import {
	COPIES_TO_C6,
	EVENT_POOL,
	eventPool4,
	eventPools,
	FEATURED_4,
	FOUR_STAR,
	STARGLITTER,
	type Banner
} from '../engine/model/params';
import { FourStarRefunds, maxedCount, rate4, stationary4 } from '../engine/model/starglitter';
import { rng } from './reference';

const SCALE = Number(process.env.VALIDATE_SCALE ?? 1);
const Ls = [30, 73, 150, 400];

function simulate4(banner: Banner, t: number, runs: number, size: number) {
	const R = rng(5);
	const st = stationary4(banner);
	const hist = Ls.map(() => new Float64Array(5 * Ls.at(-1)! + 1));
	const trio = new Int32Array(FEATURED_4);
	const pool = new Int32Array(size);
	const c = FOUR_STAR[banner];
	const value = (copies: number) =>
		STARGLITTER.char4[copies === 0 ? 0 : copies < COPIES_TO_C6 ? 1 : 2];
	for (let r = 0; r < runs; r++) {
		let u = R();
		let i = 0;
		while (i < st.length - 1 && u >= st[i]) u -= st[i++];
		let k = i >> 1;
		let g = (i & 1) === 1;
		trio.fill(0).fill(1000, 0, maxedCount(FEATURED_4, t));
		// The weapon banner's pool ends with the current trio, maxed as the character banner's.
		const off = banner === 'weapon' ? size - FEATURED_4 : size;
		pool.fill(0).fill(1000, 0, maxedCount(off, t));
		if (off < size) pool.fill(1000, off, off + maxedCount(FEATURED_4, t));
		let ref = 0;
		let li = 0;
		for (let L = 1; L <= Ls.at(-1)!; L++) {
			k++;
			if (R() < rate4(banner, k)) {
				k = 0;
				if (g || R() < c.featured) {
					g = false;
					if (banner === 'weapon') ref += STARGLITTER.weapon4;
					else {
						const j = Math.floor(R() * FEATURED_4);
						ref += value(trio[j]++);
					}
				} else {
					g = true;
					if (R() < c.offCharacter) {
						const j = Math.floor(R() * size);
						ref += value(pool[j]++);
					} else ref += STARGLITTER.weapon4;
				}
			}
			if (L === Ls[li]) hist[li++][ref]++;
		}
	}
	return hist;
}

// The default pools at each t, and the smallest allowed at t = 0, where the expected-ownership
// approximation is weakest.
const smallest = eventPools({
	...EVENT_POOL.default,
	characters4: EVENT_POOL.range.characters4[0]
});
const cases = [...[0, 0.5, 1].map((t) => ({ t, pools: eventPools() })), { t: 0, pools: smallest }];

describe('4★ refund tables', () => {
	for (const banner of ['character', 'weapon'] as const) {
		for (const { t, pools } of cases) {
			const size = eventPool4(pools, banner);
			test(`${banner}, t = ${t}, ${size} characters`, () => {
				const runs = Math.round(5e5 * SCALE);
				const hist = simulate4(banner, t, runs, size);
				const q = new FourStarRefunds({ banner, t, poolDropsBefore: 0, pool: size });
				const lines: string[] = [];
				let worstMean = 0;
				for (let L = 0, li = 0; L <= Ls.at(-1)!; L++) {
					const d = q.next();
					if (L !== Ls[li]) continue;
					let mm = 0;
					let mv = 0;
					for (let i = 0; i < d.p.length; i++) {
						mm += (d.start + i) * d.p[i];
						mv += (d.start + i) ** 2 * d.p[i];
					}
					let sm = 0;
					let sv = 0;
					let worst = 0;
					let cm = 0;
					let cs = 0;
					for (let x = 0; x < hist[li].length; x++) {
						sm += (x * hist[li][x]) / runs;
						sv += (x * x * hist[li][x]) / runs;
						cm += x >= d.start && x < d.start + d.p.length ? d.p[x - d.start] : 0;
						cs += hist[li][x] / runs;
						if (Math.abs(cm - cs) > Math.abs(worst)) worst = cm - cs;
					}
					worstMean = Math.max(worstMean, Math.abs(mm - sm) / Math.max(1, sm));
					const sd = (v: number, m: number) => Math.sqrt(v - m * m).toFixed(2);
					lines.push(
						`L=${L}: mean ${mm.toFixed(2)} vs ${sm.toFixed(2)}, sd ${sd(mv, mm)} vs ${sd(sv, sm)}, cdf gap ${(worst * 100).toFixed(2)} pp`
					);
					li++;
				}
				console.log(`${banner} t=${t} pool=${size}: ${lines.join('; ')}`);
				expect(worstMean).toBeLessThan(0.01);
			});
		}
	}
});
