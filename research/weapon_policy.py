# Compare (1) stationary policy minimising expected number of 5* vs (2) per-horizon optimum
# for "both weapons" objectives, both in 5*-count space and in pull space.
from functools import lru_cache
import itertools
from weapon_mdp import outcomes, step, actions, V
import importlib

def rates(base, soft, step_, hard):
    r = [0.0] * (hard + 1)
    for n in range(1, hard + 1):
        p = base if n < soft else base + step_ * (n - soft + 1)
        r[n] = min(1.0, p) if n < hard else 1.0
    return r

def interval_pmf(r):
    pmf = [0.0] * len(r); surv = 1.0
    for n in range(1, len(r)):
        pmf[n] = surv * r[n]; surv *= (1 - r[n])
    return pmf

fw = interval_pmf(rates(0.007, 63, 0.07, 80))

STATES = [(a, b, fp, ch, g) for a in range(6) for b in range(6) for fp in (0, 1) for ch in 'AB' for g in (False, True)
          if not (a == 0 and b == 0)]

# (1) value iteration for min expected 5* count, stationary policy
E = {s: 0.0 for s in STATES}
def done(a, b): return a == 0 and b == 0
def q_exp(s, act, E):
    a, b, fp, ch, g = s
    fp_, ch_ = act
    v = 1.0
    for item, p in outcomes(fp_, ch_, g):
        a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
        if not done(a2, b2):
            v += p * E[(a2, b2, fp2, ch_, g2)]
    return v
for it in range(2000):
    E2 = {s: min(q_exp(s, act, E) for act in actions(s[0], s[1], s[2], s[3])) for s in STATES}
    if max(abs(E2[s] - E[s]) for s in STATES) < 1e-14: E = E2; break
    E = E2
pol = {}
for s in STATES:
    qs = {act: q_exp(s, act, E) for act in actions(s[0], s[1], s[2], s[3])}
    m = min(qs.values())
    pol[s] = sorted(act for act, v in qs.items() if v <= m + 1e-12)
if __name__ == "__main__":
    print("min-expected policy (non-trivial states, fp=1 shown when switching is chosen):")
    for s in STATES:
        a, b, fp, ch, g = s
        if a > 0 and b > 0 and len(pol[s]) == 1 and pol[s][0] != (fp, ch):
            print("  switch at", s, "->", pol[s], "E=", round(E[s], 4))
    print("E[5*] fresh (a,b)=(1,1):", E[(1, 1, 0, 'A', False)], " (5,5):", E[(5, 5, 0, 'A', False)], " (1,0):", E[(1, 0, 0, 'A', False)])

# P(done within k 5*) under stationary policy
def stationary_curve(s0, K, choose):
    dist = {s0: 1.0}; out = [0.0] * (K + 1); acc = 0.0
    for k in range(1, K + 1):
        nd = {}
        for s, pm in dist.items():
            a, b, fp, ch, g = s
            fp_, ch_ = choose(s)
            for item, p in outcomes(fp_, ch_, g):
                a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
                if done(a2, b2): acc += pm * p
                else:
                    k2 = (a2, b2, fp2, ch_, g2); nd[k2] = nd.get(k2, 0) + pm * p
        dist = nd; out[k] = acc
    return out

if __name__ == "__main__":
    for (a, b) in [(1, 1), (1, 2), (2, 2), (1, 5), (5, 5)]:
        s0 = (a, b, 0, 'A', False)
        K = 20
        st = stationary_curve(s0, K, lambda s: pol[s][0])
        opt = [V(*s0, k) for k in range(K + 1)]
        gap = max(o - x for o, x in zip(opt, st))
        print(f"(a,b)=({a},{b}) max gap in P(done<=k 5*) per-horizon-opt minus stationary: {gap:.3e}")

# pull space: P(done within N pulls) = sum_k P(K5 = k) P(T_k <= N); per-N optimum requires a pull-level DP.
# Pull-level finite-horizon DP with decisions at 5* events (pity is 0 at each decision except start).
import functools
def conv(a, b):
    out = [0.0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x == 0: continue
        for j, y in enumerate(b):
            out[i + j] += x * y
    return out

NMAX = 480
# F[n] = P(first 5* within n pulls from pity 0)
cdf1 = [0.0] * (NMAX + 1)
for n in range(1, NMAX + 1):
    cdf1[n] = cdf1[n - 1] + (fw[n] if n < len(fw) else 0.0)

@functools.lru_cache(maxsize=None)
def Vp(a, b, fp, ch, g, R):
    """max P(done within R pulls) from a decision point with pity 0."""
    if a == 0 and b == 0: return 1.0
    if R <= 0: return 0.0
    best = 0.0
    for fp_, ch_ in actions(a, b, fp, ch):
        v = 0.0
        for x in range(1, min(R, 77) + 1):
            px = fw[x]
            if px == 0: continue
            for item, p in outcomes(fp_, ch_, g):
                a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
                v += px * p * Vp(a2, b2, fp2, ch_, g2, R - x)
        best = max(best, v)
    return best

def stationary_pull_curve(s0, Ns, choose):
    # pmf over 5* count then mix with T_k
    K = 30
    dist = {s0: 1.0}; pk = [0.0] * (K + 1)
    for k in range(1, K + 1):
        nd = {}
        for s, pm in dist.items():
            a, b, fp, ch, g = s
            fp_, ch_ = choose(s)
            for item, p in outcomes(fp_, ch_, g):
                a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
                if done(a2, b2): pk[k] += pm * p
                else:
                    k2 = (a2, b2, fp2, ch_, g2); nd[k2] = nd.get(k2, 0) + pm * p
        dist = nd
    Tk = [1.0]; res = {N: 0.0 for N in Ns}
    for k in range(1, K + 1):
        Tk = conv(Tk, fw)
        c = 0.0; cum = [0.0] * (len(Tk))
        for i, v in enumerate(Tk):
            c += v; cum[i] = c
        for N in Ns:
            res[N] += pk[k] * (cum[min(N, len(cum) - 1)])
    return res

import sys
sys.setrecursionlimit(100000)
if __name__ == "__main__":
    for (a, b) in [(1, 1), (1, 2), (2, 2)]:
        s0 = (a, b, 0, 'A', False)
        Ns = list(range(10, 81 * (a + b) + 1, 10))
        st = stationary_pull_curve(s0, Ns, lambda s: pol[s][0])
        gaps = [(N, Vp(*s0, N) - st[N]) for N in Ns]
        worst = max(gaps, key=lambda t: t[1])
        print(f"pulls: (a,b)=({a},{b}) max gap per-budget-opt minus stationary = {worst[1]:.3e} at N={worst[0]}")
