# Size of the Fate Point tradeoff when both weapons are wanted: for each first action at the start of an
# objective (then the min-expected-5* policy), P(objective complete within R pulls). Reports where each
# action is better and by how much, plus each action's guarantee point.
import sys
sys.setrecursionlimit(200000)
import weapon_policy as P
import weapon_policy_lex as L

fw = P.fw
pol_minE = lambda s: P.pol[s][0]

def curve_from(s, Nmax):
    if s[0] == 0 and s[1] == 0:
        return [1.0] * (Nmax + 1)
    st = P.stationary_pull_curve(s, list(range(0, Nmax + 1)), pol_minE)
    return [st[R] for R in range(Nmax + 1)]

def first_action_curves(s0, Nmax):
    out = {}
    for act in L.valid_actions(s0):
        cur = [0.0] * (Nmax + 1)
        for p, t in L.succ(s0, act):
            ct = curve_from(t, Nmax)
            for R in range(1, Nmax + 1):
                cur[R] += p * sum(fw[x] * ct[R - x] for x in range(1, min(R, 77) + 1))
        out[act] = cur
    return out

def worst_5star(s0, act):
    return 1 + max(L.minimax(t) if False else worst_minE(t) for p, t in L.succ(s0, act))

def worst_minE(s):
    if s[0] == 0 and s[1] == 0: return 0
    return 1 + max(worst_minE(t) for p, t in L.succ(s, pol_minE(s)))

def name(s0, act):
    a, b, fp, ch, g = s0
    if act == (fp, ch): return f"keep chart {ch}" + (" (Fate Point)" if fp else "")
    return f"chart {act[1]}" + (" (gives up Fate Point)" if fp else "")

CASES = [
    ("A x1 + B x1, Fate Point toward A (got B while needing B x2)", (1, 1, 1, 'A', False)),
    ("A x1 + B x2, Fate Point toward A", (1, 2, 1, 'A', False)),
    ("A x1 + B x2, fresh banner", (1, 2, 0, 'A', False)),
    ("A x2 + B x3, Fate Point toward A", (2, 3, 1, 'A', False)),
    ("A x1 + B x1, fresh banner", (1, 1, 0, 'A', False)),
]
if __name__ == "__main__":
    for label, s0 in CASES:
        Nmax = 77 * L.minimax(s0)
        fac = first_action_curves(s0, Nmax)
        acts = list(fac)
        print(f"\n{label}   state={s0}")
        if len(acts) < 2:
            print("  only one sensible first action"); continue
        a, b = acts
        d = [fac[a][R] - fac[b][R] for R in range(Nmax + 1)]
        ra = max(range(Nmax + 1), key=lambda R: d[R]); rb = min(range(Nmax + 1), key=lambda R: d[R])
        # ranges where one is better by >= 0.01 pp
        ranges, cur = [], None
        for R in range(1, Nmax + 1):
            w = a if d[R] >= 1e-4 else (b if d[R] <= -1e-4 else None)
            if w is not None and (cur is None or cur[0] != w):
                cur = [w, R, R]; ranges.append(cur)
            elif w is not None:
                cur[2] = R
        for act in acts:
            print(f"  {name(s0, act):<32} worst case {worst_5star(s0, act)} 5*")
        print(f"  max advantage: {name(s0, a)} +{d[ra] * 100:.2f} pp at R={ra} ({fac[a][ra]:.4f} vs {fac[b][ra]:.4f}); "
              f"{name(s0, b)} +{-d[rb] * 100:.2f} pp at R={rb} ({fac[b][rb]:.4f} vs {fac[a][rb]:.4f})")
        print("  better by >= 0.01 pp: " + ", ".join(f"{name(s0, w)} for {lo}-{hi}" for w, lo, hi in ranges))
