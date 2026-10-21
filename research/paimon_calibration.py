# Diagnostics and constants from paimon.moe's public global wish stats (https://api.paimon.moe/wish?banner=<id>).
#
# 1. Per-banner 50/50 win rate = non-guaranteed featured 5* / (non-guaranteed featured 5* + standard 5*).
# 2. Site bias, measured on pre-5.0 banners where the true rate is exactly 50%.
# 3. Data-quality check: since 5.5, paimon.moe's upload validator (paimon-moe-api src/queue/wish.ts) rejects
#    any banner upload containing Mizuki, who joined the standard pool in 5.5. That drops Mizuki losses together
#    with whole uploads and biases post-5.5 50/50 rates upward. The script prints the guaranteed-to-loss ratio
#    and whether Mizuki ever appears as a standard 5*. While the filter is in place, the post-5.5 rate must NOT
#    be used to calibrate the Radiance counter-2 rate (the app's default is anchored to the official 55%).
#    The "corrected" figures below are printed for reference only.
# 4. 4* composition per banner type (featured / off-banner characters / off-banner weapons) for Starglitter rates.
#    Unaffected by the filter (rejection depends only on a 5* in the upload).
#
# Downloads are cached in ./paimon_cache. Requires node (to read paimon.moe's banners.js) and curl.
import json, os, subprocess, sys

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "paimon_cache")
os.makedirs(CACHE, exist_ok=True)

def curl(url, path):
    if not os.path.exists(path):
        subprocess.run(["curl", "-s", "-m", "30", "-o", path, url], check=True)

curl("https://raw.githubusercontent.com/MadeBaruna/paimon-moe/main/src/data/banners.js", os.path.join(CACHE, "banners.mjs"))
BANNERS = json.loads(subprocess.check_output(["node", "-e", """
import('./banners.mjs').then(({banners}) => console.log(JSON.stringify({
  characters: banners.characters.map((b, i) => ({id: 300001 + i, name: b.shortName, start: b.start, version: b.version, featured: b.featured || [], rare: b.featuredRare || []})),
  weapons: banners.weapons.map((b, i) => ({id: 400001 + i, name: b.shortName, start: b.start, version: b.version, featured: b.featured || [], rare: b.featuredRare || []})),
})));
"""], cwd=CACHE))

def stats(bid):
    path = os.path.join(CACHE, f"{bid}.json")
    curl(f"https://api.paimon.moe/wish?banner={bid}", path)
    d = json.load(open(path))
    return d if "list" in d else None

def fifty_fifty(b):
    d = stats(b["id"])
    feat = [x for x in d["list"] if x["name"] in b["featured"]]
    F = sum(x["count"] for x in feat); G = sum(x["guaranteed"] for x in feat)
    return F - G, G, d["total"]["legendary"] - F  # won, guaranteed, standard

def consolidated(r0, r1, r2):
    a = 0.5 * (1 - r1); b = 0.5 * (1 - r2); w0 = 0.5 + 0.5 * r0
    return (1 + w0) / (2 + a + a * b)

def solve_r2(target, base=0.00018):
    lo, hi = 0.0, 1.0
    for _ in range(200):
        mid = (lo + hi) / 2
        lo, hi = (mid, hi) if consolidated(base, base, mid) < target else (lo, mid)
    return lo

def stationary(r):
    T = [[0.0] * 4 for _ in range(4)]
    for c in range(4):
        if c == 3: T[3][1] = 1.0; continue
        T[c][max(c - 1, 0)] += 0.5; T[c][1] += 0.5 * r[c]; T[c][c + 1] += 0.5 * (1 - r[c])
    pi = [0.25] * 4
    for _ in range(10000):
        pi = [sum(pi[i] * T[i][j] for i in range(4)) for j in range(4)]
    lost = [pi[c] * 0.5 * (1 - r[c]) for c in range(3)]
    post = [0.0] + [x / sum(lost) for x in lost]
    return pi, post

if __name__ == "__main__":
    chars = [b for b in BANNERS["characters"] if b["id"] >= 300055 and b["start"] < "2026-10-01"]
    rows = []
    print(f"{'id':>7} {'ver':>4} {'start':>10} {'banner':<12} {'won':>8} {'std':>8} {'50/50':>7}")
    for b in chars:
        W, G, S = fifty_fifty(b)
        rows.append((b, W, G, S))
        print(f"{b['id']:>7} {b['version']:>4} {b['start'][:10]:>10} {b['name'][:12]:<12} {W:>8} {S:>8} {W / (W + S):>7.2%}")

    def agg(lo, hi):
        sel = [r for r in rows if lo <= r[0]["id"] < hi]
        return sum(r[1] for r in sel), sum(r[2] for r in sel), sum(r[3] for r in sel)
    pre, mid, post = agg(300055, 300070), agg(300074, 300080), agg(300080, 400000)
    rate = lambda t: t[0] / (t[0] + t[2])
    bias = rate(pre) - 0.5
    m = (pre[0] - pre[2]) / pre[1]   # share of guaranteed featured counted as wins, if that is the bias mechanism
    def corrected(t):
        W, G, S = t
        return rate(t) - bias, (W - m * G) / (W - m * G + S)
    print(f"\npre-5.0 (4.1-4.8): observed {rate(pre):.3%} -> site bias {bias * 100:+.2f} pp")
    for name, t in [("pre-5.0", pre), ("5.2-5.4", mid), ("5.5+", post)]:
        add, mis = corrected(t)
        print(f"{name:8}: observed {rate(t):.3%}; 'bias-corrected' {add:.2%} / {mis:.2%} (reference only); "
              f"guaranteed/loss ratio {t[1] / t[2]:.3f}; n = {t[0] + t[2]:,}")

    mizuki_seen = False
    for b in chars:
        if b["id"] >= 300080 and "yumemizuki_mizuki" not in b["featured"]:
            d = stats(b["id"])
            if any(x["name"] == "yumemizuki_mizuki" for x in d["list"]):
                mizuki_seen = True; break
    print(f"\nMizuki present as a standard 5* in any post-5.5 banner: {mizuki_seen}"
          + ("" if mizuki_seen else "  -> upload filter still active; post-5.5 50/50 rates are biased upward"))

    r2 = solve_r2(0.55)
    pi, post_g = stationary([0.00018, 0.00018, r2, 1.0])
    print(f"app default (official 55% long run): r2 = {r2:.4f} (featured at counter 2: {0.5 + 0.5 * r2:.2%})")
    print("stationary counter before a 50/50:", [f"{x:.4f}" for x in pi], " given guaranteed:", [f"{x:.4f}" for x in post_g])

    print("\n4* composition (last 12 banners of each type):")
    for kind, recent in [("characters", BANNERS["characters"]), ("weapons", BANNERS["weapons"])]:
        sel = [b for b in recent if b["start"] < "2026-10-01"][-12:]
        F = C = Wp = R = A = 0
        for b in sel:
            d = stats(b["id"])
            five = sum(x["count"] for x in d["list"] if x["name"] in b["featured"])
            std5 = d["total"]["legendary"] - five
            rest = [x for x in d["list"] if x["name"] not in set(b["rare"]) | set(b["featured"])]
            c = sum(x["count"] for x in rest if x["type"] == "character")
            w = sum(x["count"] for x in rest if x["type"] == "weapon")
            if kind == "characters": c -= std5
            else: w -= std5
            F += sum(x["count"] for x in d["list"] if x["name"] in b["rare"]); C += c; Wp += w
            R += d["total"]["rare"]; A += d["total"]["all"]
        print(f"  {kind}: 4* rate {R / A:.3%}; featured {F / R:.2%}, off-banner characters {C / R:.2%}, off-banner weapons {Wp / R:.2%}")
