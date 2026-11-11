# The Chronicled Wish's 4* mix and item pools, from paimon.moe's public wish stats (PLAN.md §1.7).
#
# 1. Upload audit. paimon.moe's upload validator (paimon-moe-api src/queue/wish.ts) rejects an upload when a
#    5* pull has pity above 90 or a name outside the wish's 5* list and the standard 5* rewards. It never looks
#    at 4* pulls, and which 4* drops does not depend on which 5* drops, so the 4* mix of accepted uploads is
#    unbiased. (The same validator's Mizuki filter is what biases post-5.5 Character Event 50/50 rates.) The
#    script downloads the validator and checks that its only rarity test is on 5* pulls.
# 2. Per wish: the 5* and 4* pools from paimon.moe's banner list, and the 4* drops split into characters and
#    weapons, with a chi-square test that the 4* characters are equally likely. Items outside the wish's list
#    are a small attribution noise (pulls of the next Chronicled or Lightrace Wish credited to an older one).
# 3. 4* pity: the share of 4*s at each pity. paimon.moe drops each upload's last, unfinished 4* interval, which
#    raises the naive per-pull rates (more so here than on the Event banners, with ~40-56 pulls per upload),
#    but the shape is the Character Event's: flat to pull 8, soft pity on the 9th, certain on the 10th.
#
# Result (data as of 2026-11-09): 4* characters are 49.95% of the 4* drops (official: 2.55% + 2.55% base),
# uniform over the wish's list, with 4 to 13 characters per Chronicled Wish (50 on the Lightrace Wish, whose
# data paimon.moe has not published yet), and 20 to 22 4* weapons (the 18 standard ones and the region's). Downloads are cached in ./paimon_cache. Requires node and curl.
import json, math, os, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
CACHE = os.path.join(HERE, "paimon_cache")
os.makedirs(CACHE, exist_ok=True)

def curl(url, path):
    if not os.path.exists(path):
        subprocess.run(["curl", "-s", "-m", "30", "-o", path, url], check=True)

curl("https://raw.githubusercontent.com/MadeBaruna/paimon-moe/main/src/data/banners.js", os.path.join(CACHE, "banners.mjs"))
curl("https://raw.githubusercontent.com/MadeBaruna/paimon-moe-api/main/src/queue/wish.ts", os.path.join(CACHE, "api-queue-wish.ts"))
WISHES = json.loads(subprocess.check_output(["node", "-e", """
import('./banners.mjs').then(({banners}) => console.log(JSON.stringify(
  banners.chronicled.map((b, i) => ({id: 500001 + i, name: b.name, start: b.start, featured: b.featured || [], rare: b.featuredRare || []}))
)));
"""], cwd=CACHE))
STANDARD5 = {"jean", "qiqi", "keqing", "mona", "diluc", "tighnari", "dehya", "yumemizuki_mizuki"}

def stats(bid):
    path = os.path.join(CACHE, f"{bid}.json")
    curl(f"https://api.paimon.moe/wish?banner={bid}", path)
    d = json.load(open(path))
    return d if "list" in d else None

def chi2_sf(x, k):
    """Upper tail of a chi-square with k degrees of freedom (Wilson-Hilferty)."""
    z = ((x / k) ** (1 / 3) - (1 - 2 / (9 * k))) / math.sqrt(2 / (9 * k))
    return 0.5 * math.erfc(z / math.sqrt(2))

if __name__ == "__main__":
    src = open(os.path.join(CACHE, "api-queue-wish.ts")).read()
    checks = [line.strip() for line in src.splitlines() if "pull[6]" in line and line.strip().startswith("if")]
    print("Upload validator rarity checks:", checks)
    print("  -> only 5* pulls are validated" if checks == ["if (pull[6] === 5) {"] else "  -> CHANGED: re-audit before trusting the mix")

    print(f"\n{'id':>7} {'wish':<34} {'5* chars':>8} {'std':>3} {'5* wpns':>7} {'4* chars':>8} {'4* wpns':>7} {'uploads':>8} {'4*s':>9} {'chars':>7} {'chi2 p':>7} {'noise':>6}")
    C = W = 0
    for w in WISHES:
        d = stats(w["id"])
        if d is None:
            print(f"{w['id']:>7} {w['name'][:34]:<34}  (no data published)")
            continue
        types = {x["name"]: x["type"] for x in d["list"]}
        five = set(w["featured"]); four = set(w["rare"])
        chars5 = [n for n in w["featured"] if types.get(n) == "character"]
        weapons5 = [n for n in w["featured"] if types.get(n, "weapon") == "weapon"]
        rare = [x for x in d["list"] if x["name"] in four]
        chars4 = [x["count"] for x in rare if x["type"] == "character"]
        weapons4 = [x["count"] for x in rare if x["type"] == "weapon"]
        c, wp = sum(chars4), sum(x["count"] for x in rare if x["type"] == "weapon")
        noise = sum(x["count"] for x in d["list"] if x["name"] not in five | four)
        mean = c / len(chars4)
        chi2 = sum((x - mean) ** 2 / mean for x in chars4)
        C += c; W += wp
        std = len([n for n in chars5 if n in STANDARD5])
        print(f"{w['id']:>7} {w['name'][:34]:<34} {len(chars5):>8} {std:>3} {len(weapons5):>7} {len(chars4):>8} {len(weapons4):>7} {d['total']['users']:>8} {c + wp:>9} {c / (c + wp):>7.2%} {chi2_sf(chi2, len(chars4) - 1):>7.2f} {noise / (c + wp):>6.3%}")
    share = C / (C + W)
    print(f"\npooled: 4* characters {share:.3%} of {C + W:,} 4* drops (SE {math.sqrt(share * (1 - share) / (C + W)):.3%}); model 50%")

    print("\n4* share by pity (naive rates, raised by dropped unfinished intervals):")
    for bid in [w["id"] for w in WISHES]:
        d = stats(bid)
        if d is None: continue
        pc = d["pityCount"]["rare"]; left = sum(pc); rates = []
        for x in pc:
            rates.append(x / left if left else 0); left -= x
        print(f"  {bid}: " + " ".join(f"{r:.3f}" for r in rates))
    print("  model:  " + " ".join(f"{r:.3f}" for r in [0.051] * 8 + [0.561, 1.0]))
