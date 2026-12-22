# /// script
# requires-python = ">=3.11"
# dependencies = ["numpy", "pydantic"]
# ///
"""Silly Stat of the Day data.

build.py --fetch    download annual series (network) -> series.json
build.py --search   offline: print the strongest pairs (and the pair count)
build.py --build    offline: picks.json + series.json -> src/data/silly-stats.json
build.py --check    offline: recompute everything in the output and fail loudly
"""

import argparse
import csv
import io
import itertools
import html
import json
import re
import sys
import subprocess
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
from pydantic import BaseModel, ConfigDict, field_validator

HERE = Path(__file__).parent
SERIES_FILE = HERE / "series.json"
CATALOG_FILE = HERE / "catalog.json"
PICKS_FILE = HERE / "picks.json"
OUT_FILE = HERE.parent.parent / "src" / "data" / "silly-stats.json"

MIN_N = 10
N_ENTRIES = 30
MAX_REUSE = 2
TRICKS = ("trend", "small sample", "comparison", "hidden cause")
NFL_URL = (
    "https://github.com/nflverse/nflverse-data/releases/download/schedules/games.csv"
)
NFL_PAGE = "https://github.com/nflverse/nflverse-data/releases/tag/schedules"
NFL_SOURCE = "nflverse (CC-BY 4.0), regular-season games"


class Series(BaseModel):
    model_config = ConfigDict(extra="forbid")
    label: str
    unit: str
    source: str
    source_url: str
    points: list[tuple[int, float]]


class Entry(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    headline: str
    why_bogus: str
    category: str
    r: float
    n: int
    x: Series
    y: Series

    @field_validator("category")
    @classmethod
    def _category(cls, v: str) -> str:
        if v not in ("sports", "random"):
            raise ValueError("category must be sports or random")
        return v


class Output(BaseModel):
    model_config = ConfigDict(extra="forbid")
    pairs_searched: int
    entries: list[Entry]


def get(url: str, tries: int = 2) -> str:
    """Download text with curl (python's urllib stalls behind the sandbox proxy); retry, then raise."""
    for attempt in range(tries):
        r = subprocess.run(["curl", "-sSL", "--http1.1", "-m", "25", "--fail", url],
                           capture_output=True, text=True)
        if r.returncode == 0:
            return r.stdout
        time.sleep(2)
        if attempt == tries - 1:
            raise RuntimeError(f"curl {r.returncode} for {url}: {r.stderr.strip()}")
    raise AssertionError("unreachable")


# ---------- fetch ----------


def fetch_nfl(lo: int, hi: int) -> dict[str, dict]:
    """Season-level summaries of regular-season games with a final score."""
    by_season = defaultdict(list)
    for g in csv.DictReader(io.StringIO(get(NFL_URL))):
        if (
            g["game_type"] == "REG"
            and g["home_score"] != ""
            and lo <= int(g["season"]) <= hi
        ):
            by_season[int(g["season"])].append(g)

    def num(rows: list[dict], col: str) -> list[float]:
        return [float(g[col]) for g in rows if g[col] not in ("", "NA")]

    def per_season(f) -> list[list[float]]:
        return [[s, round(f(rows), 4)] for s, rows in sorted(by_season.items())]

    def share(rows: list[dict], pred) -> float:
        return 100 * sum(pred(g) for g in rows) / len(rows)

    margin = lambda g: abs(float(g["home_score"]) - float(g["away_score"]))
    outdoor = lambda rows: [g for g in rows if g["roof"] in ("outdoors", "open")]
    specs = {
        "points_per_team": (
            "NFL points per team per game",
            "points",
            lambda r: np.mean(num(r, "home_score") + num(r, "away_score")),
        ),
        "home_win_pct": (
            "NFL home-team win rate",
            "%",
            lambda r: share(
                r, lambda g: float(g["home_score"]) > float(g["away_score"])
            ),
        ),
        "ot_games": (
            "NFL overtime games",
            "games per season",
            lambda r: sum(g["overtime"] == "1" for g in r),
        ),
        "shutouts": (
            "NFL shutouts",
            "games per season",
            lambda r: sum(
                float(g["home_score"]) == 0 or float(g["away_score"]) == 0 for g in r
            ),
        ),
        "avg_margin": (
            "NFL average winning margin",
            "points",
            lambda r: np.mean([margin(g) for g in r]),
        ),
        "one_score_pct": (
            "NFL games decided by 8 points or fewer",
            "%",
            lambda r: share(r, lambda g: margin(g) <= 8),
        ),
        "blowouts": (
            "NFL games won by 21+ points",
            "games per season",
            lambda r: sum(margin(g) >= 21 for g in r),
        ),
        "high_scoring": (
            "NFL games with 50+ total points",
            "games per season",
            lambda r: sum(float(g["total"]) >= 50 for g in r),
        ),
        "dome_pct": (
            "NFL games played indoors",
            "%",
            lambda r: share(r, lambda g: g["roof"] in ("dome", "closed")),
        ),
        "avg_temp": (
            "NFL average kickoff temperature (outdoor games)",
            "°F",
            lambda r: np.mean(num(outdoor(r), "temp")),
        ),
        "avg_wind": (
            "NFL average wind (outdoor games)",
            "mph",
            lambda r: np.mean(num(outdoor(r), "wind")),
        ),
        "thursday_games": (
            "NFL Thursday games",
            "games per season",
            lambda r: sum(g["weekday"] == "Thursday" for g in r),
        ),
        "neutral_games": (
            "NFL neutral-site games",
            "games per season",
            lambda r: sum(g["location"] == "Neutral" for g in r),
        ),
        "home_rest": (
            "NFL average rest days for the home team",
            "days",
            lambda r: np.mean(num(r, "home_rest")),
        ),
        "total_line": (
            "NFL average over/under line",
            "points",
            lambda r: np.mean(num(r, "total_line")),
        ),
        "home_fav_line": (
            "NFL average home-team point spread",
            "points",
            lambda r: np.mean(num(r, "spread_line")),
        ),
    }
    out = {}
    for key, (label, unit, f) in specs.items():
        pts = [p for p in per_season(f) if not np.isnan(p[1])]
        out[f"nfl:{key}"] = dict(
            label=label,
            unit=unit,
            source=NFL_SOURCE,
            source_url=NFL_PAGE,
            points=pts,
            group="nfl:"
            + {
                "points_per_team": "scoring",
                "total_line": "scoring",
                "high_scoring": "scoring",
                "avg_margin": "margin",
                "one_score_pct": "margin",
                "blowouts": "margin",
                "home_win_pct": "margin",
                "home_fav_line": "margin",
            }.get(key, key),
        )
    return out


def annual_from_csv(text: str, lo: int, hi: int) -> list[list[float]]:
    """Mean per calendar year; years with under 90% of the usual observation count are dropped."""
    vals = defaultdict(list)
    for row in list(csv.reader(io.StringIO(text)))[1:]:
        if len(row) == 2 and row[1] not in ("", "."):
            vals[int(row[0][:4])].append(float(row[1]))
    modal = Counter(len(v) for y, v in vals.items() if lo <= y <= hi).most_common(1)[0][
        0
    ]
    return [
        [y, round(float(np.mean(v)), 4)]
        for y, v in sorted(vals.items())
        if lo <= y <= hi and len(v) >= 0.9 * modal
    ]


def fetch_one_fred(sid: str, label: str, lo: int, hi: int) -> tuple[str, dict | None, str]:
    """One FRED series as (key, series or None, drop reason)."""
    try:
        page = get(f"https://fred.stlouisfed.org/series/{sid}")
        if "copyright-public-domain" not in page:
            return sid, None, "not marked public domain"
        title = re.search(r'og:title" content="([^"]+)"', page)
        units = re.search(r'series-meta-value-units">([^<]+)<', page)
        if not (title and units):
            return sid, None, "no title or units on the FRED page"
        src = re.search(r'fg-source-link-gtm" rel="nofollow" href="[^"]*" target="_blank">([^<]+)<', page)
        pts = annual_from_csv(get(f"https://fred.stlouisfed.org/graph/fredgraph.csv?id={sid}"), lo, hi)
    except Exception as e:  # noqa: BLE001 -- recorded in the report, series is skipped, never invented
        return sid, None, f"{type(e).__name__} {e}"
    if len(pts) < MIN_N:
        return sid, None, f"only {len(pts)} full years"
    name = src.group(1).strip() if src else "unknown"
    unit = units.group(1).strip()
    return sid, dict(label=label, unit=unit, fred_unit=unit,
                     fred_title=html.unescape(title.group(1)), points=pts, group=f"fred:{sid}",
                     source=f"{name} via FRED, St. Louis Fed (public domain, citation requested)",
                     source_url=f"https://fred.stlouisfed.org/series/{sid}"), ""


def save(series: dict) -> None:
    SERIES_FILE.write_text(json.dumps({"series": series}, indent=1) + "\n")


def fetch() -> None:
    """Serial and resumable: series already in series.json are kept, each new one is saved as it arrives."""
    catalog = json.loads(CATALOG_FILE.read_text())
    lo, hi = catalog["years"]
    series = json.loads(SERIES_FILE.read_text())["series"] if SERIES_FILE.exists() else {}
    if not any(k.startswith("nfl:") for k in series):
        series |= fetch_nfl(lo, hi)
        save(series)
    print("nfl series:", sum(k.startswith("nfl:") for k in series), flush=True)
    for sid, label in catalog["fred"]:
        if f"fred:{sid}" in series:
            continue
        _, s, why = fetch_one_fred(sid, label, lo, hi)
        if s:
            series[f"fred:{sid}"] = s
            save(series)
            print("saved  ", sid, len(s["points"]), "years |", label, "|", s["fred_title"], "|", s["unit"], flush=True)
        else:
            print("dropped", sid, why[:150], flush=True)
        time.sleep(1)
    labels = [s["label"] for s in series.values()]
    assert len(labels) == len(set(labels)), "duplicate labels"
    print(f"total {len(series)} series", flush=True)


# ---------- search ----------


def load_series() -> dict[str, dict]:
    return json.loads(SERIES_FILE.read_text())["series"]


def aligned(a: dict, b: dict) -> tuple[list[int], np.ndarray, np.ndarray]:
    da, db = dict(map(tuple, a["points"])), dict(map(tuple, b["points"]))
    years = sorted(set(da) & set(db))
    return years, np.array([da[y] for y in years]), np.array([db[y] for y in years])


def pearson(x: np.ndarray, y: np.ndarray) -> float:
    if x.std() == 0 or y.std() == 0:
        return float("nan")
    return float(np.corrcoef(x, y)[0, 1])


def search(series: dict[str, dict]) -> tuple[int, list[tuple[float, int, str, str]]]:
    """All pairs from different groups with at least MIN_N shared years."""
    found, count = [], 0
    for (ka, a), (kb, b) in itertools.combinations(series.items(), 2):
        if a["group"] == b["group"]:
            continue
        years, x, y = aligned(a, b)
        if len(years) < MIN_N:
            continue
        count += 1
        r = pearson(x, y)
        if not np.isnan(r):
            found.append((r, len(years), ka, kb))
    return count, sorted(found, key=lambda t: -abs(t[0]))


def cmd_search(top: int, min_n: int) -> None:
    series = load_series()
    count, found = search(series)
    print(f"{count} pairs searched over {len(series)} series")
    for r, n, ka, kb in [f for f in found if f[1] >= min_n][:top]:
        print(
            f"{r:+.3f} n={n:2d}  {ka}  |  {kb}  ({series[ka]['label']} / {series[kb]['label']})"
        )


# ---------- build ----------


def series_block(s: dict, years: list[int]) -> dict:
    keep = set(years)
    return {k: s[k] for k in ("label", "unit", "source", "source_url")} | {
        "points": [p for p in s["points"] if p[0] in keep]
    }


def cmd_build() -> None:
    series = load_series()
    count, _ = search(series)
    entries = []
    for p in json.loads(PICKS_FILE.read_text()):
        a, b = series[p["x"]], series[p["y"]]
        years, x, y = aligned(a, b)
        entries.append(
            {
                "id": p["id"],
                "headline": p["headline"],
                "why_bogus": p["why_bogus"],
                "category": p["category"],
                "r": round(pearson(x, y), 3),
                "n": len(years),
                "x": series_block(a, years),
                "y": series_block(b, years),
            }
        )
    OUT_FILE.write_text(
        json.dumps({"pairs_searched": count, "entries": entries}, indent=1) + "\n"
    )
    print(f"wrote {OUT_FILE} with {len(entries)} entries, pairs_searched={count}")


# ---------- check ----------


def check(out_file: Path, series_file: Path) -> list[str]:
    """Return a list of problems; empty means the output file is consistent with the saved series."""
    errors = []
    out = Output.model_validate_json(out_file.read_text())
    series = json.loads(series_file.read_text())["series"]
    by_label = {s["label"]: s for s in series.values()}
    count, _ = search(series)
    if out.pairs_searched != count:
        errors.append(f"pairs_searched {out.pairs_searched} != recomputed {count}")
    if len(out.entries) != N_ENTRIES:
        errors.append(f"{len(out.entries)} entries, need {N_ENTRIES}")
    ids = [e.id for e in out.entries]
    if len(ids) != len(set(ids)):
        errors.append("duplicate entry ids")
    uses = Counter()
    for e in out.entries:
        tag = e.id
        for field in ("id", "headline", "why_bogus"):
            if not getattr(e, field).strip():
                errors.append(f"{tag}: empty {field}")
        sentences = [s for s in re.split(r"(?<=[.!?])\s+", e.why_bogus.strip()) if s]
        if not 1 <= len(sentences) <= 3:
            errors.append(f"{tag}: why_bogus has {len(sentences)} sentences, need 1-3")
        if not any(t in e.why_bogus.lower() for t in TRICKS):
            errors.append(f"{tag}: why_bogus names none of {TRICKS}")
        sx, sy = by_label.get(e.x.label), by_label.get(e.y.label)
        if sx is None or sy is None:
            errors.append(f"{tag}: series not in series.json")
            continue
        uses.update([e.x.label, e.y.label])
        kinds = sorted(k.startswith("nfl") for k in (sx["group"], sy["group"]))
        if (e.category == "sports") != (kinds == [False, True]) or (
            e.category == "random" and kinds != [False, False]
        ):
            errors.append(f"{tag}: category {e.category} does not match its series")
        for side, s in ((e.x, sx), (e.y, sy)):
            if s["group"].startswith("fred:") and side.unit != s["fred_unit"]:
                errors.append(f"{tag}: {side.label} unit {side.unit!r} != FRED unit {s['fred_unit']!r}")
        years, x, y = aligned(sx, sy)
        if e.n != len(years) or e.n < MIN_N:
            errors.append(f"{tag}: n={e.n}, recomputed {len(years)} (min {MIN_N})")
        r = pearson(x, y)
        if e.r != round(r, 3):
            errors.append(f"{tag}: r={e.r}, recomputed {r:.3f}")
        for side, s in ((e.x, sx), (e.y, sy)):
            if [list(p) for p in side.points] != [
                p for p in s["points"] if p[0] in set(years)
            ]:
                errors.append(f"{tag}: {side.label} points differ from series.json")
            for k in ("unit", "source", "source_url"):
                if getattr(side, k) != s[k]:
                    errors.append(f"{tag}: {side.label} {k} differs from series.json")
    errors += [
        f"series used {n} times: {label}" for label, n in uses.items() if n > MAX_REUSE
    ]
    cats = Counter(e.category for e in out.entries)
    if not 18 <= cats["sports"] <= 22 or cats["sports"] + cats["random"] != len(
        out.entries
    ):
        errors.append(f"category split {dict(cats)} is not about 20 sports / 10 random")
    return errors


def cmd_check(out_file: Path, series_file: Path) -> int:
    errors = check(out_file, series_file)
    for e in errors:
        print("FAIL", e, file=sys.stderr)
    if not errors:
        print(f"OK: {N_ENTRIES} entries recomputed from {series_file.name}")
    return 1 if errors else 0


def main() -> int:
    p = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    p.add_argument("--fetch", action="store_true")
    p.add_argument("--search", action="store_true")
    p.add_argument("--build", action="store_true")
    p.add_argument("--check", action="store_true")
    p.add_argument("--top", type=int, default=100)
    p.add_argument("--min-n", type=int, default=MIN_N)
    p.add_argument("--out", type=Path, default=OUT_FILE)
    p.add_argument("--series", type=Path, default=SERIES_FILE)
    a = p.parse_args()
    if a.fetch:
        fetch()
    elif a.search:
        cmd_search(a.top, a.min_n)
    elif a.build:
        cmd_build()
    elif a.check:
        return cmd_check(a.out, a.series)
    else:
        p.error("pick one of --fetch --search --build --check")
    return 0


if __name__ == "__main__":
    sys.exit(main())
