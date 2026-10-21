# Weapon banner "both weapons" objective: is there a policy that is optimal for every horizon?
# State at a 5* decision point: (a, b, fp, chart, g)
#   a, b = copies of A / B still needed; fp in {0,1}; chart in {'A','B'}; g = featured-guarantee flag
# Decision before each 5*: keep chart, or switch (switch resets fp to 0).
from functools import lru_cache
import itertools

def outcomes(fp, chart, g):
    """Distribution over obtained item given effective (fp, chart, g)."""
    other = 'B' if chart == 'A' else 'A'
    if fp == 1:
        return [(chart, 1.0)]
    if g:
        return [(chart, 0.5), (other, 0.5)]
    return [(chart, 0.375), (other, 0.375), ('S', 0.25)]

def step(a, b, fp, chart, g, item):
    if item == 'A': a = max(0, a - 1)
    if item == 'B': b = max(0, b - 1)
    if item == chart:
        fp2 = 0
    else:
        fp2 = 1
    g2 = (item == 'S')
    return a, b, fp2, g2

def actions(a, b, fp, chart):
    """Possible (fp, chart) after decision."""
    acts = [(fp, chart)]
    other = 'B' if chart == 'A' else 'A'
    acts.append((0, other))
    return acts

@lru_cache(maxsize=None)
def V(a, b, fp, chart, g, k):
    """Max P(done within k more 5*)."""
    if a == 0 and b == 0: return 1.0
    if k == 0: return 0.0
    best = -1
    for fp_, ch in actions(a, b, fp, chart):
        v = 0.0
        for item, p in outcomes(fp_, ch, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch, g, item)
            v += p * V(a2, b2, fp2, ch, g2, k - 1)
        best = max(best, v)
    return best

def best_actions(a, b, fp, chart, g, k, tol=1e-15):
    vals = []
    for fp_, ch in actions(a, b, fp, chart):
        v = 0.0
        for item, p in outcomes(fp_, ch, g):
            a2, b2, fp2, g2 = step(a, b, fp_, ch, g, item)
            v += p * V(a2, b2, fp2, ch, g2, k - 1)
        vals.append(((fp_, ch), v))
    m = max(v for _, v in vals)
    return frozenset(act for act, v in vals if v >= m - tol), vals

# Candidate stationary policy: never switch while holding a fate point toward a still-needed weapon;
# with fp=0, chart the weapon with more remaining copies (tie: keep current chart).
def policy(a, b, fp, chart, g):
    other = 'B' if chart == 'A' else 'A'
    rem = {'A': a, 'B': b}
    if rem[chart] == 0:
        return (0, other)
    if fp == 1:
        return (fp, chart)
    if rem[other] > rem[chart]:
        return (0, other)
    return (fp, chart)

if __name__ == "__main__":
    conflicts = []
    KMAX = 40
    for a, b in itertools.product(range(0, 6), range(0, 6)):
        if a == 0 and b == 0: continue
        for fp, chart, g in itertools.product((0, 1), ('A', 'B'), (False, True)):
            rem = {'A': a, 'B': b}
            if fp == 1 and rem[chart] == 0: continue  # unreachable
            if fp == 1 and g and False: pass
            pa = policy(a, b, fp, chart, g)
            for k in range(1, KMAX + 1):
                opt, vals = best_actions(a, b, fp, chart, g, k)
                if pa not in opt:
                    conflicts.append((a, b, fp, chart, g, k, pa, sorted(opt), vals))
    print("conflicts for candidate policy:", len(conflicts))
    for c in conflicts[:15]:
        print(c)

    # Also: is there ANY horizon-independent optimal action at each state?
    nonstat = []
    for a, b in itertools.product(range(0, 6), range(0, 6)):
        if a == 0 and b == 0: continue
        for fp, chart, g in itertools.product((0, 1), ('A', 'B'), (False, True)):
            rem = {'A': a, 'B': b}
            if fp == 1 and rem[chart] == 0: continue
            common = None
            for k in range(1, KMAX + 1):
                opt, _ = best_actions(a, b, fp, chart, g, k)
                common = opt if common is None else (common & opt)
            if not common:
                nonstat.append((a, b, fp, chart, g))
    print("states with no horizon-independent optimal action:", nonstat)
