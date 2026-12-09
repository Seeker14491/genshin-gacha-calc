"""Min-expected-5★ policy for any number of targets from one Chronicled Wish (PLAN.md §1.7).

Generalizes `chronicled_two_target.py`. The wish has k items of the path's type (5★ characters on a
character path, 5★ weapons on a weapon path); the card wants some of them, each a number of copies.
Before each 5★ the player keeps the designation, designates the same item again, or designates
another target; either change resets the Fate Point. With a Fate Point the 5★ is the Designated Item;
without one it is the Designated Item with 1/2, and otherwise one of the other k - 1 items of the
type, each with 1/(2(k - 1)) (the even split, decided 2026-10-24). Any 5★ but the Designated Item
gives a Fate Point toward it.

Symmetry: a finished target is no different from an item the card doesn't want, so the value of a
state depends only on k and the multiset of copies still needed, and without a Fate Point the
designation is free to change, so it isn't part of the state. In exact rationals:

    V1(r, X) = min(1 + V0(r - X), V0(r))        a Fate Point toward X: keep it, or give it up
    V0(r)    = min over needed X of the fixed point of
               v = 1 + V0(r - X)/2 + sum over needed Y != X of q V1(r - Y, X) + q (k - M) min(a, v)

with q = 1/(2(k - 1)), M the targets still needed and a = 1 + V0(r - X). The last term is a 5★ that
helps no target, after which the Fate Point is kept (v >= a) or given up (v < a). Giving it up
there and designating X again would make the objective's 5★ count unbounded; the script checks
that min-E never does.

Prints per k: E[5★s] for a few cards against separate cards (1.5 a copy), whether min-E designates
the target needing the most copies (ties: any of them), and when it gives up a Fate Point: whether
that depends only on the copies the Fate Point's target needs (x) and the most any other needs (y),
as a threshold y >= y0(x), and whom it designates then.
"""

from fractions import Fraction
from functools import lru_cache
from itertools import combinations_with_replacement

MAX_COPIES = 7  # not owned to C6
MAX_TARGETS = 5


def solver(k):
    q = Fraction(1, 2 * (k - 1))

    def minus(r, i):
        """Needs r after a copy of target i, sorted, without finished targets."""
        out = list(r)
        out[i] -= 1
        return tuple(sorted((x for x in out if x), reverse=True))

    @lru_cache(maxsize=None)
    def v0(r):
        """Expected 5★s from needs r (descending, positive) without a Fate Point; the best Xs."""
        if not r:
            return Fraction(0), ()
        m = len(r)
        values = []
        for i in range(m):
            a = 1 + v0(minus(r, i))[0]
            c = 1 + Fraction(1, 2) * v0(minus(r, i))[0]
            for j in range(m):
                if j != i:
                    c += q * v1_at(minus(r, j), r[i])
            d = q * (k - m)
            keep = c + d * a
            # Without unwanted items (k = m) no 5★ leaves a Fate Point to give up for the same X.
            if keep >= a or d == 0:
                values.append((keep, i, False))
            else:
                values.append((c / (1 - d), i, True))
        best = min(v for v, _, _ in values)
        return best, tuple((i, loop) for v, i, loop in values if v == best)

    def v1_at(r, x):
        """A Fate Point toward a target needing x in needs r: keep it or give it up."""
        i = r.index(x)
        return min(1 + v0(minus(r, i))[0], v0(r)[0])

    return v0, v1_at, minus


def main():
    for k in (2, 3, 4, 5, 6, 8, 12, 20):
        v0, v1_at, minus = solver(k)
        loops = 0
        most = True
        give_ups = {}  # (x, y) -> set of outcomes
        chosen = {}  # (x, y, gives up) -> whom it designates: 'same', 'most', 'other'
        for m in range(1, min(k, MAX_TARGETS) + 1):
            for combo in combinations_with_replacement(range(1, MAX_COPIES + 1), m):
                r = tuple(sorted(combo, reverse=True))
                value, best = v0(r)
                for i, loop in best:
                    if loop:
                        loops += 1
                if all(r[i] != r[0] for i, _ in best):
                    most = False
                # A Fate Point toward each distinct need x, with y the most any other needs.
                for i, x in enumerate(r):
                    if i and r[i - 1] == x:
                        continue
                    others = r[:i] + r[i + 1 :]
                    y = others[0] if others else 0
                    keep = 1 + v0(minus(r, i))[0]
                    gives = value < keep
                    give_ups.setdefault((m, x, y), set()).add(gives)
        # A threshold y0(x) per m: give up iff y >= y0. Check it doesn't depend on the rest.
        mixed = [key for key, s in give_ups.items() if len(s) > 1]
        print(f"k = {k}")
        print(f"  min-E designates a target needing the most copies: {most}")
        print(f"  loops (a Fate Point given up to designate the same item, unbounded): {loops}")
        print(
            "  give-up decided by (targets left, x, y) alone: "
            + ("yes" if not mixed else f"no, mixed at {sorted(mixed)[:6]}")
        )
        for m in range(2, min(k, MAX_TARGETS) + 1):
            rows = []
            for x in range(1, MAX_COPIES + 1):
                ys = [y for y in range(1, MAX_COPIES + 1) if give_ups.get((m, x, y)) == {True}]
                if ys:
                    rows.append(f"x={x}: y>={ys[0]}" + ("" if ys == list(range(ys[0], ys[-1] + 1)) and ys[-1] == MAX_COPIES else f" (ys {ys})"))
            print(f"  {m} targets left, give up a Fate Point toward x when another needs y: " + ("; ".join(rows) or "never"))
        for r in ((1, 1), (2, 2), (1, 1, 1), (7, 7), (3, 1), (2, 2, 2), (1, 1, 1, 1)):
            if len(r) <= k:
                print(f"    E[{' + '.join(f'x{x}' for x in r)}] = {float(v0(r)[0]):.4f} 5★s (separate cards: {1.5 * sum(r):.1f})")


if __name__ == "__main__":
    main()
