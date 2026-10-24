"""Min-expected-5★ policy for two targets from one Chronicled Wish (PLAN.md §1.7, "Later").

State at a 5★: copies of A and B still needed, Fate Points (0/1) and the Designated Item (A or B).
Before each 5★ the player keeps the designation, designates the other target, or designates the same
one again; either change resets the Fate Point. With a Fate Point the 5★ is the Designated Item;
without one it is the Designated Item with 1/2, and otherwise one of the other k - 1 items of its
type, assumed equally likely (the even split, decided 2026-10-24). Any 5★ but the Designated Item
gives a Fate Point.

Prints, per pool size k, the expected 5★s for A x1 + B x1 without a Fate Point (two separate
single-target cards need 3), and the states holding a Fate Point where min-E gives it up, with the
5★s saved on average.
"""

M = 7  # copies: not owned to C6


def solve(k):
    states = [(a, b, fp, d) for a in range(M + 1) for b in range(M + 1) for fp in (0, 1) for d in "AB"]
    E = {s: 0.0 for s in states}

    def other(d):
        return "B" if d == "A" else "A"

    def outcomes(fp, d):
        if fp:
            return [(d, 1.0)]
        return [(d, 0.5), (other(d), 0.5 / (k - 1)), ("X", 0.5 * (k - 2) / (k - 1))]

    def step(s, d, item):
        a, b = s[0], s[1]
        if item == "A":
            a = max(0, a - 1)
        if item == "B":
            b = max(0, b - 1)
        return (a, b, 0 if item == d else 1, d)

    def moves(s):
        return [("keep", s[2], s[3]), ("designate the other", 0, other(s[3])), ("designate again", 0, s[3])]

    def q(s, fp, d):
        v = 1.0
        for item, p in outcomes(fp, d):
            if p:
                t = step(s, d, item)
                if t[0] or t[1]:
                    v += p * E[t]
        return v

    for _ in range(100000):
        delta = 0.0
        for s in states:
            if s[0] or s[1]:
                v = min(q(s, fp, d) for _, fp, d in moves(s))
                delta = max(delta, abs(v - E[s]))
                E[s] = v
        if delta < 1e-15:
            break

    give_ups = []
    for s in states:
        a, b, fp, d = s
        if not fp or (a if d == "A" else b) == 0:
            continue  # a Fate Point is only ever toward a target still needed
        values = [(q(s, f, dd), name) for name, f, dd in moves(s)]
        best = min(v for v, _ in values)
        choice = next(name for v, name in values if v <= best + 1e-12)
        if choice != "keep":
            give_ups.append((s, choice, values[0][0] - best))
    return E, give_ups


for k in (2, 3, 4, 5):
    E, give_ups = solve(k)
    print(f"k = {k}: E[A x1 + B x1, no Fate Point] = {E[(1, 1, 0, 'A')]:.4f} 5★s; "
          f"min-E gives up a Fate Point in {len(give_ups)} states")
    for (a, b, fp, d), choice, saved in give_ups:
        print(f"    A {a}, B {b}, Fate Point toward {d}: {choice}, saves {saved:.5f} 5★s")
