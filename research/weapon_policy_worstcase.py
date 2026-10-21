# Compare stationary weapon policies: expected 5*, worst-case 5* (guarantee threshold), gap to per-budget optimum.
import sys, io, contextlib
sys.setrecursionlimit(100000)
with contextlib.redirect_stdout(io.StringIO()):
    import weapon_policy as P
from weapon_mdp import outcomes, step, actions
from functools import lru_cache

pol_minE = lambda s: P.pol[s][0]

def keep_fp(s):
    a, b, fp, ch, g = s
    other = 'B' if ch == 'A' else 'A'
    rem = {'A': a, 'B': b}
    if rem[ch] == 0: return (0, other)
    if fp == 1: return (1, ch)
    if rem[other] > rem[ch]: return (0, other)
    return (0, ch)

def worst(s, choose):
    @lru_cache(maxsize=None)
    def W(s):
        a, b, fp, ch, g = s
        if a == 0 and b == 0: return 0
        fp_, ch_ = choose(s)
        m = 0
        for item, p in outcomes(fp_, ch_, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
            m = max(m, 1 + W((a2, b2, fp2, ch_, g2)))
        return m
    return W(s)

@lru_cache(maxsize=None)
def minimax(s):
    a, b, fp, ch, g = s
    if a == 0 and b == 0: return 0
    best = 10**9
    for fp_, ch_ in actions(a, b, fp, ch):
        if {'A': a, 'B': b}[ch_] == 0: continue
        m = 0
        for item, p in outcomes(fp_, ch_, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
            m = max(m, 1 + minimax((a2, b2, fp2, ch_, g2)))
        best = min(best, m)
    return best

def expected(s, choose):
    @lru_cache(maxsize=None)
    def E(s):
        a, b, fp, ch, g = s
        if a == 0 and b == 0: return 0.0
        fp_, ch_ = choose(s)
        v = 1.0
        for item, p in outcomes(fp_, ch_, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
            v += p * E((a2, b2, fp2, ch_, g2))
        return v
    return E(s)

for (a, b) in [(1, 1), (1, 2), (2, 2), (1, 3), (2, 3), (1, 5), (5, 5)]:
    s0 = (a, b, 0, 'A', False)
    Nmax = min(700, 78 * (a + b + 1))
    Ns = list(range(1, Nmax + 1))
    row = [f"(a,b)=({a},{b}) minimax 5*={minimax(s0)}"]
    for name, ch in [("minE", pol_minE), ("keepFP", keep_fp)]:
        st = P.stationary_pull_curve(s0, Ns, ch)
        gaps = [(N, P.Vp(*s0, N) - st[N]) for N in Ns]
        w = max(gaps, key=lambda t: t[1])
        row.append(f"{name}: E5*={expected(s0, ch):.4f} worst5*={worst(s0, ch)} maxgap={w[1]:.2e}@N={w[0]}")
    print(" | ".join(row), flush=True)
