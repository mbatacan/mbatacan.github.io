"""Run: uv run --python 3.12 --with pytest --with numpy --with pydantic pytest scripts/silly-stats"""

import copy
import importlib.util
import json
from pathlib import Path

import pytest

HERE = Path(__file__).parent
spec = importlib.util.spec_from_file_location("silly_build", HERE / "build.py")
build = importlib.util.module_from_spec(spec)
spec.loader.exec_module(build)

OUT = build.OUT_FILE
SERIES = build.SERIES_FILE


def problems(tmp_path: Path, mutate) -> list[str]:
    data = json.loads(OUT.read_text())
    mutate(data)
    f = tmp_path / "out.json"
    f.write_text(json.dumps(data))
    try:
        return build.check(f, SERIES)
    except Exception as e:  # schema errors count as a failed check
        return [str(e)]


def test_committed_file_passes() -> None:
    assert build.check(OUT, SERIES) == []


def test_wrong_r_fails(tmp_path: Path) -> None:
    def m(d):
        d["entries"][0]["r"] = round(d["entries"][0]["r"] - 0.05, 3)

    assert any("recomputed" in e for e in problems(tmp_path, m))


def test_wrong_n_fails(tmp_path: Path) -> None:
    def m(d):
        d["entries"][0]["n"] += 1

    assert any("n=" in e for e in problems(tmp_path, m))


def test_changed_point_fails(tmp_path: Path) -> None:
    def m(d):
        d["entries"][0]["x"]["points"][0][1] += 1

    assert any("points differ" in e for e in problems(tmp_path, m))


def test_29_entries_fail(tmp_path: Path) -> None:
    def m(d):
        d["entries"].pop()

    assert any("need 30" in e for e in problems(tmp_path, m))


def test_missing_field_fails(tmp_path: Path) -> None:
    def m(d):
        del d["entries"][3]["why_bogus"]

    assert problems(tmp_path, m)


def test_wrong_pairs_searched_fails(tmp_path: Path) -> None:
    def m(d):
        d["pairs_searched"] += 1

    assert any("pairs_searched" in e for e in problems(tmp_path, m))


def test_series_used_three_times_fails(tmp_path: Path) -> None:
    def m(d):
        first = copy.deepcopy(d["entries"][0]["x"])
        for e in d["entries"][1:3]:
            e["x"] = first

    assert problems(tmp_path, m)


def test_pairs_exclude_short_overlaps() -> None:
    a = {"group": "a", "points": [[y, float(y)] for y in range(2000, 2009)]}
    b = {"group": "b", "points": [[y, float(y)] for y in range(2000, 2009)]}
    c = {"group": "c", "points": [[y, float(y)] for y in range(2000, 2010)]}
    d = {"group": "d", "points": [[y, float(y * y)] for y in range(2000, 2010)]}
    count, found = build.search({"a": a, "b": b, "c": c, "d": d})
    assert count == 1 and found[0][2:] == ("c", "d")


@pytest.mark.parametrize("n", [0, 4])
def test_why_bogus_sentence_limit(tmp_path: Path, n: int) -> None:
    def m(d):
        d["entries"][0]["why_bogus"] = " ".join(["Shared trend."] * n)

    assert problems(tmp_path, m)


def test_unit_differing_from_fred_unit_fails(tmp_path: Path) -> None:
    def m(d):
        d["entries"][0]["y"]["unit"] = "billions of $"

    assert any("FRED unit" in e for e in problems(tmp_path, m))


def test_same_wrong_unit_in_series_and_entry_fails(tmp_path: Path) -> None:
    """A hand-typed unit copied into both files must still be caught against the FRED unit."""
    data = json.loads(SERIES.read_text())
    out = json.loads(OUT.read_text())
    label = out["entries"][0]["y"]["label"]
    for s in data["series"].values():
        if s["label"] == label:
            s["unit"] = "billions of $"
    out["entries"][0]["y"]["unit"] = "billions of $"
    series_f, out_f = tmp_path / "series.json", tmp_path / "out.json"
    series_f.write_text(json.dumps(data))
    out_f.write_text(json.dumps(out))
    errors = build.check(out_f, series_f)
    assert any("FRED unit" in e for e in errors)
