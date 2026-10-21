# 4* consolidated rates (joint 5*/4* pity, 5* priority) and Starglitter return per pull at the slider extremes.
def rates(base, soft, step, hard):
    r = [0.0] * (hard + 1)
    for n in range(1, hard + 1):
        p = base if n < soft else base + step * (n - soft + 1)
        r[n] = min(1.0, p) if n < hard else 1.0
    return r

def consolidated4(r5, r4):
    H5 = len(r5) - 1; H4 = len(r4) - 1
    # state: (pity5, pity4) = pulls since last 5*/4*
    dist = {(0, 0): 1.0}
    for it in range(4000):
        nd = {}; f5 = 0.0; f4 = 0.0
        for (a, b), m in dist.items():
            p5 = r5[min(a + 1, H5)]
            p4 = min(r4[min(b + 1, H4)], 1 - p5)
            p3 = 1 - p5 - p4
            k = (0, b + 1 if b + 1 < 20 else 19); nd[k] = nd.get(k, 0) + m * p5; f5 += m * p5
            k = (a + 1, 0); nd[k] = nd.get(k, 0) + m * p4; f4 += m * p4
            if p3 > 0:
                k = (a + 1, b + 1); nd[k] = nd.get(k, 0) + m * p3
        dist = nd
    return f5, f4

r5c = rates(0.006, 74, 0.06, 90); r4c = rates(0.051, 9, 0.51, 10)
r5w = rates(0.007, 63, 0.07, 80); r4w = rates(0.060, 8, 0.60, 10)
f5c, f4c = consolidated4(r5c, r4c)
f5w, f4w = consolidated4(r5w, r4w)
print(f"char banner: 5* {f5c:.5%}  4* {f4c:.5%}")
print(f"weapon banner: 5* {f5w:.5%}  4* {f4w:.5%}")

# featured share with guarantee: char 50% -> 2/3 featured; weapon 75% -> 0.8 featured
for t in (0.0, 0.4, 1.0):
    sg4_char = (5/6) * 5 * t + (1/6) * 2
    sg4_weap = 0.1 * 5 * t + 0.9 * 2
    print(f"t={t}: SG/4* char {sg4_char:.3f} -> {f4c*sg4_char:.4f} SG/pull ({f4c*sg4_char/5:.2%} refund); "
          f"weapon {sg4_weap:.3f} -> {f4w*sg4_weap:.4f} SG/pull ({f4w*sg4_weap/5:.2%} refund)")

# CR counter stationary distribution (for an "I don't know my counter" option)
r = [0.00018, 0.00018, 0.0897306969800003, 1.0]
import itertools
# chain over 50/50 events only: state c before a 50/50
T = [[0.0] * 4 for _ in range(4)]
for c in range(4):
    if c == 3: T[3][1] = 1.0; continue
    win = 0.5; cr = 0.5 * r[c]; lose = 0.5 * (1 - r[c])
    T[c][max(c - 1, 0)] += win; T[c][1] += cr; T[c][c + 1] += lose
pi = [0.25] * 4
for _ in range(10000):
    pi = [sum(pi[i] * T[i][j] for i in range(4)) for j in range(4)]
print("stationary counter before a 50/50:", [round(x, 5) for x in pi])
# given currently guaranteed (just lost): counter after the loss
lost = [pi[c] * 0.5 * (1 - r[c]) if c < 3 else 0 for c in range(4)]
s = sum(lost); post = [0.0] * 4
for c in range(3): post[c + 1] += lost[c] / s
print("counter distribution given guaranteed:", [round(x, 5) for x in post])
