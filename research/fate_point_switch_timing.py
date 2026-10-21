# Two-weapon Fate Point strategy with switch timing (standard library only).
#
# Reference: the true per-budget optimum, where the chart may be changed (or the course cancelled and
# re-charted) before ANY pull, as the game allows. Decision set before each pull, from (fp, chart):
#   keep (fp, chart) | chart the other weapon (0, other) | cancel and re-chart the same weapon (0, chart)
#
# Candidate family offered to the player ("switch timing"): hold decided state d1 while pity < k, then move
# to d2 before the pull at pity k (k = 0 means switch now, k = 77 means never). After the first 5* the
# fixed min-expected-5* policy (weapon_policy.pol) takes over. For each start state we report:
#   - largest gap of the best family member (chosen per budget) to the per-pull optimum
#   - largest gap of "first move only" (no timing: switch now or never) to the per-pull optimum
#   - example best timings
import weapon_policy as P
from weapon_mdp import outcomes, step

r = P.rates(0.007, 63, 0.07, 80)                # r[n]: 5* rate on the n-th pull since the last 5*
PMAX = 77                                       # pity values 0..76 (pull 77 is a certain 5*)
f = [0.0] * (PMAX + 1); surv = 1.0              # f[x]: first 5* exactly x pulls after pity 0
for x in range(1, PMAX + 1):
    f[x] = surv * r[x]; surv *= 1 - r[x]
NR = [r[p + 1] for p in range(PMAX)]            # rate of the next pull at pity p

A_MAX, B_MAX = 2, 3
STATES = [(a, b, fp, ch, g) for a in range(A_MAX + 1) for b in range(B_MAX + 1)
          for fp in (0, 1) for ch in 'AB' for g in (False, True)]
IDX = {s: i for i, s in enumerate(STATES)}
S = len(STATES)
DONE = [s[0] == 0 and s[1] == 0 for s in STATES]

def decisions(s):
    a, b, fp, ch, g = s
    other = 'B' if ch == 'A' else 'A'
    return sorted({IDX[(a, b, fp, ch, g)], IDX[(a, b, 0, other, g)], IDX[(a, b, 0, ch, g)]})

def succ(d):
    a, b, fp, ch, g = STATES[d]
    res = []
    for item, p in outcomes(fp, ch, g):
        a2, b2, fp2, g2 = step(a, b, fp, ch, g, item)
        res.append((p, IDX[(a2, b2, fp2, ch, g2)]))
    return res

SUCC = [succ(d) for d in range(S)]
DEC = [decisions(s) for s in STATES]

def per_pull_optimum(Rmax):
    """V[R][s][p]: max P(done within R more pulls) at pity p, decisions before every pull."""
    V = [[[1.0 if DONE[s] else 0.0] * PMAX for s in range(S)]]
    for R in range(1, Rmax + 1):
        prev = V[-1]
        hit = [sum(p * prev[j][0] for p, j in SUCC[d]) for d in range(S)]
        cur = []
        for s in range(S):
            if DONE[s]:
                cur.append([1.0] * PMAX); continue
            row = [0.0] * PMAX
            for d in DEC[s]:
                pd, hd = prev[d], hit[d]
                for p in range(PMAX):
                    nr = NR[p]
                    v = nr * hd + ((1 - nr) * pd[p + 1] if p + 1 < PMAX else 0.0)
                    if v > row[p]: row[p] = v
            cur.append(row)
        V.append(cur)
    return V

def min_e_start(Rmax):
    """U[R][s]: P(done within R) from a 5* event in state s (pity 0) under the min-E policy."""
    pol = {}
    for i, s in enumerate(STATES):
        if DONE[i]: continue
        fp_, ch_ = P.pol[s][0]
        pol[i] = IDX[(s[0], s[1], fp_, ch_, s[4])]
    Wd = [[1.0 if DONE[d] else 0.0] * PMAX for d in range(S)]      # decided state d at pity p
    U = [[1.0 if DONE[s] else 0.0 for s in range(S)]]
    for R in range(1, Rmax + 1):
        hit = [sum(p * U[-1][j] for p, j in SUCC[d]) for d in range(S)]
        new = []
        for d in range(S):
            if DONE[d]:
                new.append([1.0] * PMAX); continue
            prev, hd = Wd[d], hit[d]
            new.append([NR[p] * hd + ((1 - NR[p]) * prev[p + 1] if p + 1 < PMAX else 0.0) for p in range(PMAX)])
        Wd = new
        U.append([1.0 if DONE[s] else Wd[pol[s]][0] for s in range(S)])
    return U

def family_curves(s0, U, N):
    """curves[(d1, d2, k)] = list over R in 0..N, for start state s0 at pity 0, min-E after the first 5*."""
    ds = DEC[IDX[s0]]
    C = {}
    for d in ds:
        # cumulative over x of f[x] * sum_o p_o * U[R - x][succ]  -> C[d][k][R]
        rows = [[0.0] * (N + 1)]
        for x in range(1, PMAX + 1):
            row = rows[-1][:]
            for R in range(x, N + 1):
                row[R] += f[x] * sum(p * U[R - x][j] for p, j in SUCC[d])
            rows.append(row)
        C[d] = rows
    out = {}
    for d1 in ds:
        for d2 in ds:
            if d1 != d2 and STATES[d2][2] > STATES[d1][2]:   # a given-up Fate Point cannot come back
                continue
            for k in ([PMAX] if d1 == d2 else range(0, PMAX + 1)):
                c1, c2k, c2 = C[d1][k], C[d2][k], C[d2][PMAX]
                out[(d1, d2, k)] = [c1[R] + c2[R] - c2k[R] for R in range(N + 1)]
    return out

def label(s0, d):
    a, b, fp, ch, g = STATES[d]
    if (fp, ch) == (s0[2], s0[3]): return "keep" + (" Fate Point" if fp else f" chart {ch}")
    if ch == s0[3]: return f"cancel+re-chart {ch}"
    return f"chart {ch}" + (" (drop Fate Point)" if s0[2] else "")

if __name__ == "__main__":
    import weapon_policy_lex as L
    starts = [(a, b, fp, ch, g) for a in (1, 2) for b in (1, 2, 3)
              for fp, ch, g in [(0, 'A', False), (0, 'A', True), (1, 'A', False), (1, 'A', True), (1, 'B', False)]]
    Rmax = 77 * max(L.minimax(s) for s in starts)
    V = per_pull_optimum(Rmax)
    U = min_e_start(Rmax)
    worst_family = worst_first = (0.0, None)
    for s0 in starts:
        N = 77 * L.minimax(s0)
        opt = [V[R][IDX[s0]][0] for R in range(N + 1)]
        fam = family_curves(s0, U, N)
        best = [max(c[R] for c in fam.values()) for R in range(N + 1)]
        first = [max(c[R] for (d1, d2, k), c in fam.items() if d1 == d2 or k == 0) for R in range(N + 1)]
        gf = max(range(N + 1), key=lambda R: opt[R] - best[R]); g1 = max(range(N + 1), key=lambda R: opt[R] - first[R])
        worst_family = max(worst_family, (opt[gf] - best[gf], (s0, gf)))
        worst_first = max(worst_first, (opt[g1] - first[g1], (s0, g1)))
        print(f"{str(s0):28} timing family gap {(opt[gf] - best[gf]) * 100:6.3f} pp @R={gf:<4} | "
              f"first-move-only gap {(opt[g1] - first[g1]) * 100:6.3f} pp @R={g1}", flush=True)
    print(f"\nworst timing-family gap: {worst_family[0] * 100:.3f} pp at {worst_family[1]}")
    print(f"worst first-move-only gap: {worst_first[0] * 100:.3f} pp at {worst_first[1]}")

    s0 = (1, 1, 1, 'A', False)
    fam = family_curves(s0, U, 231)
    keep_key = (IDX[s0], IDX[s0], PMAX)
    print(f"\nExample {s0} (A x1 + B x1, Fate Point toward A):")
    for R in [137, 160, 175, 193, 200, 206]:
        (d1, d2, k), c = max(fam.items(), key=lambda kv: kv[1][R])
        timing = "never" if d1 == d2 else ("now" if k == 0 else f"if no 5* by pity {k}")
        print(f"  budget {R}: optimum {V[R][IDX[s0]][0]:.4%}; best: '{label(s0, d1)}' then '{label(s0, d2)}' "
              f"switch {timing}: {c[R]:.4%}; keep throughout {fam[keep_key][R]:.4%}")
