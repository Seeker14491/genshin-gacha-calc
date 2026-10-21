# Lexicographic stationary policy: (1) minimise worst-case 5* count (minimax), (2) then minimise expected 5*.
# Compare against per-budget optimum (Vp) over the full range, plus worst-case thresholds.
import sys, io, contextlib
sys.setrecursionlimit(200000)
with contextlib.redirect_stdout(io.StringIO()):
    import weapon_policy as P
from weapon_mdp import outcomes, step, actions
from functools import lru_cache

def valid_actions(s):
    a, b, fp, ch, g = s
    rem = {'A': a, 'B': b}
    return [act for act in actions(a, b, fp, ch) if rem[act[1]] > 0]

def succ(s, act):
    a, b, fp, ch, g = s
    fp_, ch_ = act
    for item, p in outcomes(fp_, ch_, g):
        a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
        yield p, (a2, b2, fp2, ch_, g2)

def done(s): return s[0] == 0 and s[1] == 0

@lru_cache(maxsize=None)
def minimax(s):
    if done(s): return 0
    return min(max(1 + minimax(t) for p, t in succ(s, act)) for act in valid_actions(s))

def allowed(s):
    m = minimax(s)
    return [act for act in valid_actions(s) if max(1 + minimax(t) for p, t in succ(s, act)) == m]

STATES = [s for s in P.STATES]
E = {s: 0.0 for s in STATES}
def qE(s, act):
    return 1.0 + sum(p * (0.0 if done(t) else E[t]) for p, t in succ(s, act))
for _ in range(5000):
    E2 = {s: min(qE(s, act) for act in allowed(s)) for s in STATES}
    d = max(abs(E2[s] - E[s]) for s in STATES); E = E2
    if d < 1e-14: break
lex = {}
for s in STATES:
    qs = [(qE(s, act), act) for act in allowed(s)]
    lex[s] = min(qs)[1]

def worst(s0, choose):
    @lru_cache(maxsize=None)
    def W(s):
        if done(s): return 0
        return max(1 + W(t) for p, t in succ(s, choose(s)))
    return W(s0)

pol_minE = lambda s: P.pol[s][0]
pol_lex = lambda s: lex[s]

if __name__ == "__main__":
    for (a, b) in [(1, 1), (1, 2), (2, 2), (1, 3), (2, 3)]:
        for s0 in [(a, b, 0, 'A', False), (a, b, 1, 'A', False), (a, b, 1, 'B', False), (a, b, 0, 'A', True)]:
            mm = minimax(s0)
            Nmax = 77 * mm
            Ns = list(range(1, Nmax + 1))
            res = []
            for name, ch in [("minE", pol_minE), ("lex", pol_lex)]:
                st = P.stationary_pull_curve(s0, Ns, ch)
                gaps = [(N, P.Vp(*s0, N) - st[N]) for N in Ns]
                w = max(gaps, key=lambda t: t[1])
                res.append(f"{name}: worst5*={worst(s0, ch)} E5*={sum(0 for _ in [0]) or 0:.0f} maxgap={w[1]:.2e}@N={w[0]}(opt={P.Vp(*s0, w[0]):.5f})")
            print(f"{s0} minimax={mm} | " + " | ".join(res), flush=True)
