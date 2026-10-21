# Pigeonhole effect on 4* Starglitter for an account that starts the plan owning nothing (slider t = 0).
# A character gives 0 Starglitter only on its first copy; copies 2-7 give 2, later copies 5. Weapons always give 2.
# One character-banner run of K pulls with a single featured trio; 48 4* characters exist (3 featured + 45 off-banner).
import random
from functools import lru_cache

N_OFF = 45                       # off-banner 4* characters
R4 = [0.0] + [0.051] * 8 + [0.561, 1.0]   # 4* rate by 4* pity (character banner)
OFF_CHAR_SHARE = 0.152           # off-banner 4* that are characters (measured, paimon.moe)

def sg(copies_after):            # Starglitter for the copy that brings a character to `copies_after` copies
    return 0 if copies_after == 1 else (2 if copies_after <= 7 else 5)

def simulate(K, runs=20000, seed=1):
    rng = random.Random(seed)
    tot = 0.0
    for _ in range(runs):
        pity4 = 0; g4 = False; trio = [0, 0, 0]; off = {}; s = 0
        for _ in range(K):
            pity4 += 1
            if rng.random() >= R4[min(pity4, 10)]:
                continue
            pity4 = 0
            if g4 or rng.random() < 0.5:
                g4 = False
                i = rng.randrange(3); trio[i] += 1; s += sg(trio[i])
            else:
                g4 = True
                if rng.random() < OFF_CHAR_SHARE:
                    c = rng.randrange(N_OFF); off[c] = off.get(c, 0) + 1; s += sg(off[c])
                else:
                    s += 2
        tot += s
    return tot / runs

def worst(n4):
    """Minimum total Starglitter over all type sequences of n4 4* drops (4* guarantee respected,
    stabilization ignored, which can only lower the minimum, i.e. stays conservative)."""
    @lru_cache(maxsize=None)
    def f(k, g4, trio, new_left):
        if k == 0: return 0
        best = None
        # featured drop (forced when g4): give it to the trio member whose next copy is cheapest
        t = list(trio); i = min(range(3), key=lambda j: sg(t[j] + 1)); t[i] = min(t[i] + 1, 8)
        cand = sg(t[i] if t[i] < 8 else 8) + f(k - 1, False, tuple(sorted(t)), new_left)
        best = cand
        if not g4:   # lose the 4* 50/50: off-banner new character (0) if any left, else weapon (2)
            if new_left > 0:
                best = min(best, 0 + f(k - 1, True, trio, new_left - 1))
            best = min(best, 2 + f(k - 1, True, trio, new_left))
        return best
    return f(n4, False, (0, 0, 0), N_OFF)

if __name__ == "__main__":
    print(f"{'pulls':>6} {'old model (all chars 0)':>24} {'avg w/ pigeonhole':>18} {'worst w/ pigeonhole':>20} {'worst w/o':>10}")
    for K in [90, 180, 360, 720, 1260]:
        n4 = K // 10
        old = K * 0.13059 * 0.2842 * 2
        print(f"{K:>6} {old:>24.1f} {simulate(K):>18.1f} {worst(n4):>20} {0:>10}")
