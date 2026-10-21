# Per-pull optimal Fate Point policy: the chart may be changed before ANY pull (not only right after a 5*).
# Compares against the "first action at a 5* event, then min-E" curves. Case: need A x1 + B x1,
# Fate Point toward A, no featured guarantee, weapon pity 0.
import sys
from functools import lru_cache
sys.setrecursionlimit(1000000)
import weapon_policy as P
from weapon_mdp import outcomes, step

W = P.rates(0.007, 63, 0.07, 80)   # per-pull 5* rate by pity (1-based)

def done(a, b): return a == 0 and b == 0

@lru_cache(maxsize=None)
def V(a, b, fp, ch, g, pity, R):
    """max P(done within R more pulls); decisions (keep / switch chart) allowed before every pull."""
    if done(a, b): return 1.0
    if R == 0: return 0.0
    best = 0.0
    other = 'B' if ch == 'A' else 'A'
    for fp_, ch_ in ((fp, ch), (0, other)):
        r = W[min(pity + 1, 80)]
        v = (1 - r) * V(a, b, fp_, ch_, g, pity + 1, R - 1) if r < 1 else 0.0
        for item, p in outcomes(fp_, ch_, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch_, g, item)
            v += r * p * V(a2, b2, fp2, ch_, g2, 0, R - 1)
        best = max(best, v)
    return best

if __name__ == "__main__":
    s0 = (1, 1, 1, 'A', False)
    for R in [137, 193, 206, 231]:
        per_pull = V(*s0, 0, R)
        first_only = P.Vp(*s0, R)
        print(f"budget {R}: per-pull optimum {per_pull:.6%}   decisions-only-at-5* optimum {first_only:.6%}   "
              f"gain {(per_pull - first_only) * 100:.3f} pp")
