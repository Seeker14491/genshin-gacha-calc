# One 4* item's drop rate on the Event banners, from paimon.moe's public wish stats (PLAN.md §1.8).
#
# 1. Featured 4*s: the per-pull rate of one featured item (character banner: 1 of 3 characters; weapon banner:
#    1 of 5 weapons), and a chi-square test that the featured items are equally likely.
# 2. Off-banner pools: how many 4* characters and weapons drop off-banner, their per-item rate, and their
#    uniformity. paimon.moe lists no 3* items. An off-banner item with many "guaranteed" drops was featured
#    on an adjacent banner and picked up pulls credited to the wrong phase: it counts in the pool but is left
#    out of the uniformity test and the per-item rate.
# 3. Debut rule: each 4* character's off-banner rate on the banners after its debut, as a multiple of the
#    banner's typical off-banner character. A new 4* is absent (about 0x) until the next version.
# 4. The weapon banner's off-banner weapons: the 18 standard 4* weapons (the character banner's off-banner
#    weapons) minus the featured ones among them.
# 5. Audit of the two factors of one featured item's rate, which don't match the model separately: 4* per
#    pull against the engine's collision rule (1 - r5)*r4 and the alternative min(r4, 1 - r5), and the
#    featured share against 2/3 (4/5 on the weapon banner). paimon.moe's client (src/functions/wish.js)
#    counts every pull and every 4* of a banner in total.all and total.rare, so the ratio is not raised by
#    the unfinished intervals that bias its per-pity 4* rates.
#
# Unaffected by the Mizuki upload filter (paimon_calibration.py): it rejects uploads by their 5* pulls, and
# which 4* drops does not depend on which 5* drops.
#
# Result (data as of 2026-10-19): one featured 4* character 2.86-2.91% per pull (pooled 2.891%, model 2.889%),
# one featured weapon 2.36-2.38% (pooled 2.370%, model 2.365%), uniform; off-banner pools 45 characters (42 in
# late 2025) and 18 weapons on the character banner, 48 characters on the weapon banner (49 and 46 from 7.2,
# with Valeriy). Audit: 4* per pull is 0.052 points above the engine's rule on both banners (7-9 se); the
# min rule fits the character banner but overshoots the weapon banner by 0.026 (4 se), so neither rule
# explains both. The 4* 50/50 is fair (49.93% and 24.72% of featured drops are guaranteed ones, model 50%
# and 25%); the featured share is low because 0.35-0.38% of 4*s are off-banner drops with no guaranteed drop
# after them on the same banner record (misattributed pulls, upload ends). One featured item's rate is
# closer to the engine's rule than to the min rule on both banners, so the engine keeps it. Downloads are
# cached in ./paimon_cache. Requires node and curl.
import json, math, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "paimon_cache")
os.makedirs(CACHE, exist_ok=True)

def curl(url, path):
    if not os.path.exists(path):
        subprocess.run(["curl", "-s", "-m", "30", "-o", path, url], check=True)

curl("https://raw.githubusercontent.com/MadeBaruna/paimon-moe/main/src/data/banners.js", os.path.join(CACHE, "banners.mjs"))
BANNERS = json.loads(subprocess.check_output(["node", "-e", """
import('./banners.mjs').then(({banners}) => console.log(JSON.stringify({
  characters: banners.characters.map((b, i) => ({id: 300001 + i, start: b.start, version: b.version, featured: b.featured || [], rare: b.featuredRare || []})),
  weapons: banners.weapons.map((b, i) => ({id: 400001 + i, start: b.start, version: b.version, featured: b.featured || [], rare: b.featuredRare || []})),
})));
"""], cwd=CACHE))
CH, WP = BANNERS["characters"], BANNERS["weapons"]
STANDARD5 = {"jean", "qiqi", "keqing", "mona", "diluc", "tighnari", "dehya", "yumemizuki_mizuki",
             "amos_bow", "skyward_harp", "lost_prayer_to_the_sacred_winds", "skyward_atlas", "aquila_favonia",
             "skyward_blade", "wolfs_gravestone", "skyward_pride", "primordial_jade_winged_spear", "skyward_spine"}
FIVE = {n for b in CH + WP for n in b["featured"]} | STANDARD5
SINCE = {"characters": 300090, "weapons": 400090}

def stats(bid):
    path = os.path.join(CACHE, f"{bid}.json")
    curl(f"https://api.paimon.moe/wish?banner={bid}", path)
    d = json.load(open(path))
    return d if "list" in d else None

def chi2_sf(x, k):
    """Upper tail of a chi-square with k degrees of freedom (Wilson-Hilferty)."""
    z = ((x / k) ** (1 / 3) - (1 - 2 / (9 * k))) / math.sqrt(2 / (9 * k))
    return 0.5 * math.erfc(z / math.sqrt(2))

def uniform_p(counts):
    if len(counts) < 2: return float("nan")
    m = sum(counts) / len(counts)
    return chi2_sf(sum((c - m) ** 2 / m for c in counts), len(counts) - 1)

def split(b, d):
    """The banner's 4* items: featured counts, and off-banner items by type (noisy ones flagged)."""
    four = [x for x in d["list"] if x["name"] not in FIVE]
    feat = [x["count"] for x in four if x["name"] in b["rare"]]
    off = [x for x in four if x["name"] not in b["rare"]]
    for x in off:
        x["noisy"] = x.get("guaranteed", 0) > 0.05 * x["count"]
    return feat, off

def report(kind, banners, n_feat):
    print(f"\n== {kind} banners ==")
    print(f"{'id':>6} {'start':>10} {'pulls':>11} {'4*/pull':>8} {'featured':>8} {'1 featured':>10} {'χ² p':>5}"
          f" | {'off chars':>9} {'χ² p':>5} {'each':>8} | {'off weapons':>11} {'χ² p':>5} {'each':>8}")
    for b in banners:
        d = stats(b["id"])
        if d is None: continue
        pulls, rare = d["total"]["all"], d["total"]["rare"]
        feat, off = split(b, d)
        row = f"{b['id']:>6} {b['start'][:10]:>10} {pulls:>11,} {rare / pulls:>8.3%} {sum(feat) / rare:>8.2%}" \
              f" {sum(feat) / n_feat / pulls:>10.3%} {uniform_p(feat):>5.2f}"
        for t in ("character", "weapon"):
            items = [x for x in off if x["type"] == t]
            clean = [x["count"] for x in items if not x["noisy"]]
            # Items far below the clean median are attribution noise from other banners, not pool members.
            med = sorted(clean)[len(clean) // 2] if clean else 0
            pool = [x for x in items if x["count"] > med / 20]
            clean = [c for c in clean if c > med / 20]
            each = sum(clean) / len(clean) / pulls if clean else 0
            row += f" | {len(pool):>4} ({len(clean):>2}) {uniform_p(clean):>5.2f} {each:>8.4%}"
        print(row)
    print("  off chars / off weapons: pool size (clean items); 'each' is one clean item's rate per pull")

def debuts():
    print("\n== Debut rule: a 4* character's off-banner rate after its debut, as a multiple of a typical one ==")
    first = {}
    for b in CH:
        for n in b["rare"]:
            first.setdefault(n, b)
    later = sorted([("C", b) for b in CH if b["id"] >= SINCE["characters"]] +
                   [("W", b) for b in WP if b["id"] >= SINCE["weapons"]], key=lambda x: x[1]["start"])
    for name, deb in first.items():
        if deb["id"] < SINCE["characters"]: continue
        cells = []
        for kind, b in later:
            if b["start"] < deb["start"] or name in b["rare"]: continue
            d = stats(b["id"])
            if d is None: continue
            feat, off = split(b, d)
            typical = sorted(x["count"] for x in off if x["type"] == "character" and not x["noisy"])
            typical = typical[len(typical) // 2]
            mine = next((x["count"] for x in off if x["name"] == name), 0)
            cells.append(f"{kind}{b['version']}:{mine / typical:.2f}")
        print(f"  {name} (debut {deb['version']}): " + " ".join(cells[:8]))

def weapon_pool():
    print("\n== Weapon banner: featured standard 4* weapons, and the off-banner weapons left ==")
    ref = stats(max(b["id"] for b in CH if stats(b["id"]) is not None))
    standard = {x["name"] for x in ref["list"] if x["type"] == "weapon" and x["name"] not in FIVE}
    print(f"  standard 4* weapons (latest character banner's off-banner weapons): {len(standard)}")
    for b in WP:
        if b["id"] < SINCE["weapons"]: continue
        std = [n for n in b["rare"] if n in standard]
        print(f"  {b['id']} {b['version']:>4}: {len(std)} of 5 featured are standard -> {len(standard) - len(std)} off-banner weapons")

MODEL = {
    "characters": dict(r5=lambda k: 1 if k >= 90 else min(1, 0.006 + 0.06 * max(0, k - 73)), h5=90,
                       r4=lambda k: 1 if k >= 10 else 0.561 if k >= 9 else 0.051, h4=10, feat=0.5),
    "weapons": dict(r5=lambda k: 1 if k >= 80 else min(1, 0.007 + 0.07 * max(0, k - 62)), h5=80,
                    r4=lambda k: 1 if k >= 9 else 0.66 if k >= 8 else 0.06, h4=9, feat=0.75),
}

def long_run_4(kind, rule):
    """4* per pull in the joint chain's long run: the engine's (1 - r5)*r4, or min(r4, 1 - r5)."""
    c = MODEL[kind]
    h5, h4 = c["h5"], c["h4"]
    pi = [[1 / (h5 * (h4 + 1))] * (h4 + 1) for _ in range(h5)]
    for _ in range(2000):
        nx = [[0.0] * (h4 + 1) for _ in range(h5)]
        four = 0.0
        for p5 in range(h5):
            q5 = c["r5"](p5 + 1)
            for p4 in range(h4 + 1):
                w = pi[p5][p4]
                if not w: continue
                r4, p4n = c["r4"](p4 + 1), min(p4 + 1, h4)
                q4 = (1 - q5) * r4 if rule == "engine" else min(r4, 1 - q5)
                nx[0][p4n] += w * q5
                if p5 + 1 < h5:
                    nx[p5 + 1][0] += w * q4
                    nx[p5 + 1][p4n] += w * (1 - q5 - q4)
                four += w * q4
        pi = nx
    return four

def audit():
    print("\n== Audit: 4* per pull and the featured share (pooled over the banners above; se from their spread) ==")
    for kind, banners in (("characters", CH), ("weapons", WP)):
        pulls = rare = feat = guar = 0
        rates, shares = [], []
        for b in banners:
            if b["id"] < SINCE[kind]: continue
            d = stats(b["id"])
            if d is None: continue
            f, _ = split(b, d)
            g = sum(x.get("guaranteed", 0) for x in d["list"] if x["name"] in b["rare"])
            pulls += d["total"]["all"]; rare += d["total"]["rare"]; feat += sum(f); guar += g
            rates.append(d["total"]["rare"] / d["total"]["all"]); shares.append(sum(f) / d["total"]["rare"])
        se = lambda xs: math.sqrt(sum((x - sum(xs) / len(xs)) ** 2 for x in xs) / (len(xs) - 1) / len(xs))
        fw, n = MODEL[kind]["feat"], 3 if kind == "characters" else 5
        eng, alt = long_run_4(kind, "engine"), long_run_4(kind, "min")
        print(f"  {kind}: 4*/pull {rare / pulls:.4%} (se {se(rates):.4%}); model {eng:.4%} with (1 - r5)*r4,"
              f" {alt:.4%} with min(r4, 1 - r5)")
        print(f"    featured share {feat / rare:.3%} (se {se(shares):.3%}); model {1 / (2 - fw):.3%}")
        # Every off-banner 4* is followed by a guaranteed featured one, so the two counts match in a whole
        # history. Off-banner drops beyond the guaranteed ones are pulls credited to the wrong phase (their
        # featured items read as off-banner here) and guarantees carried past an upload's end.
        unmatched = (rare - feat - guar) / rare
        print(f"    guaranteed featured drops {guar / feat:.2%} of featured (model {1 - fw:.0%}): the 50/50 is won"
              f" {1 - guar / feat:.2%}; off-banner drops with no guaranteed one after them {unmatched:.3%} of 4*s")
        print(f"    one featured item per pull {feat / n / pulls:.4%}; model {eng / (2 - fw) / n:.4%} with"
              f" (1 - r5)*r4, {alt / (2 - fw) / n:.4%} with min(r4, 1 - r5)")

if __name__ == "__main__":
    report("Character", [b for b in CH if b["id"] >= SINCE["characters"]], 3)
    report("Weapon", [b for b in WP if b["id"] >= SINCE["weapons"]], 5)
    debuts()
    weapon_pool()
    audit()
