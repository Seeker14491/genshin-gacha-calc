# "First decision budget-aware, then stationary min-E" vs full per-budget optimum.
import sys, io, contextlib
sys.setrecursionlimit(200000)
with contextlib.redirect_stdout(io.StringIO()):
    import weapon_policy as P
    import weapon_policy_lex as L
from weapon_mdp import outcomes, step, actions

fw = P.fw
pol_minE = lambda s: P.pol[s][0]

def curve_from(s, Nmax, choose):
    """P(done within R pulls) for R=0..Nmax from decision point s (pity 0) under stationary policy."""
    if s[0] == 0 and s[1] == 0:
        return [1.0] * (Nmax + 1)
    st = P.stationary_pull_curve(s, list(range(0, Nmax + 1)), choose)
    return [st[R] for R in range(Nmax + 1)]

cache = {}
def C(s, Nmax, choose):
    k = (s, Nmax)
    if k not in cache: cache[k] = curve_from(s, Nmax, choose)
    return cache[k]

def first_action_curves(s0, Nmax, choose):
    a, b, fp, ch, g = s0
    out = {}
    for act in L.valid_actions(s0):
        cur = [0.0] * (Nmax + 1)
        for p, t in L.succ(s0, act):
            ct = C(t, Nmax, choose)
            for R in range(1, Nmax + 1):
                acc = 0.0
                for x in range(1, min(R, 77) + 1):
                    acc += fw[x] * ct[R - x]
                cur[R] += p * acc
        out[act] = cur
    return out

for (a, b) in [(1, 1), (1, 2), (1, 3), (2, 3), (2, 2)]:
    for s0 in [(a, b, 1, 'A', False), (a, b, 1, 'A', True), (a, b, 0, 'A', False), (a, b, 1, 'B', False)]:
        mm = L.minimax(s0); Nmax = 77 * mm
        fac = first_action_curves(s0, Nmax, pol_minE)
        hyb = [max(c[R] for c in fac.values()) for R in range(Nmax + 1)]
        minE = fac[pol_minE(s0)] if pol_minE(s0) in fac else None
        gaps_h = max(((R, P.Vp(*s0, R) - hyb[R]) for R in range(1, Nmax + 1)), key=lambda t: t[1])
        gaps_m = max(((R, P.Vp(*s0, R) - minE[R]) for R in range(1, Nmax + 1)), key=lambda t: t[1])
        # where does the best first action switch?
        acts = list(fac.keys()); switches = []
        prev = None
        for R in range(1, Nmax + 1):
            best = max(acts, key=lambda k: fac[k][R])
            if best != prev: switches.append((R, best)); prev = best
        print(f"{s0}: minE gap {gaps_m[1]:.2e}@{gaps_m[0]} | first-decision-aware gap {gaps_h[1]:.2e}@{gaps_h[0]} | best first action by R: {switches[:6]}", flush=True)
