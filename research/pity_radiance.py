import math

def rates(base, soft, step, hard):
    r = [0.0] * (hard + 1)
    for n in range(1, hard + 1):
        p = base if n < soft else base + step * (n - soft + 1)
        r[n] = min(1.0, p) if n < hard else 1.0
    return r

def interval_pmf(r):
    pmf = [0.0] * len(r); surv = 1.0
    for n in range(1, len(r)):
        pmf[n] = surv * r[n]; surv *= (1 - r[n])
    return pmf

C = rates(0.006, 74, 0.06, 90); W = rates(0.007, 63, 0.07, 80)
fc = interval_pmf(C); fw = interval_pmf(W)
mc = sum(n * p for n, p in enumerate(fc)); mw = sum(n * p for n, p in enumerate(fw))
print("char mean", mc, "consolidated", 1 / mc)
print("weap mean", mw, "consolidated", 1 / mw)
print("weapon last pull with p<1:", max(n for n in range(1, 81) if W[n] < 1), " first p=1:", min(n for n in range(1, 81) if W[n] >= 1))
print("P(reach char 90)=", fc[90], " P(weapon 5* exactly at 77)=", fw[77], "fw[78..80]", fw[78:81])

# CR counter model: r_c = P(CR | would-lose 50/50) at counter c
def consolidated(r0, r1, r2):
    a = 0.5 * (1 - r1); b = 0.5 * (1 - r2); w0 = 0.5 + 0.5 * r0
    return (1 + w0) / (2 + a + a * b)

def solve(base):
    lo, hi = 0.0, 1.0
    for _ in range(200):
        m = (lo + hi) / 2
        if consolidated(base, base, m) < 0.55: lo = m
        else: hi = m
    return lo

print("consolidated with r=(0,0,0):", consolidated(0, 0, 0))
r2 = solve(0.00018)
print("r2 for 55% with base 0.018%:", r2, " P(featured|c=2)=", 0.5 + 0.5 * r2)
print("r2 for 55% with base 0:", solve(0.0), " 1/11=", 1 / 11)
