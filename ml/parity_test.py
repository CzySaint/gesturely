"""Check that the Python and TypeScript normalizers agree on /record exports.

    python3 ml/parity_test.py                    # the 10-frame fixture
    python3 ml/parity_test.py my-export.json ... # your own exports
    python3 ml/parity_test.py --allow-demo x.json

Each file is compared twice: against the vectors saved in it by the browser, and
against the current lib/normalizeLandmarks.ts run through Node.
"""
from __future__ import annotations

import argparse
import copy
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from normalize import CONFIG, HAND_FLOATS, load_export, normalize_frame, normalize_hand

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "parity_10frames.json"
TOLERANCE = CONFIG["parityMaxAbsDiff"]
VECTORS = ("vector126", "primary63")
METADATA = ("slotPresent", "slotHandedness", "slotConflict", "primaryHandedness", "primaryMirrored")


def run_typescript(data: dict) -> list:
    result = subprocess.run(
        ["node", str(HERE / "run_ts_normalizer.mjs")],
        input=json.dumps(data), capture_output=True, text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"TypeScript normalizer failed:\n{result.stderr}")
    return json.loads(result.stdout)


def compare(expected: list, actual: list, label: str) -> float:
    """Largest vector difference. Raises if shapes, metadata or tolerance do not match."""
    if len(expected) != len(actual):
        raise AssertionError(f"{label}: {len(expected)} frames vs {len(actual)}")
    worst = 0.0
    for i, (want, got) in enumerate(zip(expected, actual)):
        for key in METADATA:
            if want[key] != got[key]:
                raise AssertionError(f"{label}: frame {i} {key}: {want[key]} vs {got[key]}")
        for key in VECTORS:
            a, b = np.asarray(want[key], float), np.asarray(got[key], float)
            if a.shape != b.shape or not (np.isfinite(a).all() and np.isfinite(b).all()):
                raise AssertionError(f"{label}: frame {i} {key} has a bad shape or value")
            worst = max(worst, float(np.abs(a - b).max()))
    if not worst < TOLERANCE:
        raise AssertionError(f"{label}: max_abs_diff {worst:.3g} is not < {TOLERANCE}")
    return worst


def check_layouts() -> None:
    """Every layout is contiguous and starts with the same two hand slots."""
    layouts = CONFIG["layouts"]
    active = layouts[CONFIG["activeLayout"]]
    if active["status"] != "active" or active["keypointCount"] * 3 != HAND_FLOATS * 2:
        raise AssertionError("activeLayout does not match vector126")
    for name, layout in layouts.items():
        position = 0
        for segment in layout["segments"]:
            indices = segment.get("sourceIndices", range(segment["count"]))
            if segment["start"] != position or len(set(indices)) != segment["count"]:
                raise AssertionError(f"layout {name}: segment {segment['name']} is inconsistent")
            position += segment["count"]
        if position != layout["keypointCount"]:
            raise AssertionError(f"layout {name}: keypointCount is not {position}")
        if layout["segments"][:2] != layouts["hands-v1"]["segments"]:
            raise AssertionError(f"layout {name}: hand slots moved")


def check_invariants(data: dict) -> None:
    """Properties of the contract that parity alone would not catch."""
    for frame in data["frames"]:
        base = normalize_frame(frame["hands"], frame["width"], frame["height"])
        swapped = normalize_frame(frame["hands"][::-1], frame["width"], frame["height"])
        if not np.array_equal(base["vector126"], swapped["vector126"]):
            raise AssertionError("detection order changed the hand slots")
        if frame["hasGlove"] and data["source"] != "mediapipe-live":
            raise AssertionError("synthetic frame carries glove data")
        for hand in frame["hands"]:
            # The same hand, re-expressed as if filmed in a frame with swapped dimensions
            w, h = frame["width"], frame["height"]
            rotated = np.asarray(hand["landmarks"]) * [w / h, h / w, w / h]
            diff = np.abs(normalize_hand(hand["landmarks"], w, h) - normalize_hand(rotated, h, w))
            if not diff.max() < TOLERANCE:
                raise AssertionError(f"portrait/landscape differ by {diff.max():.3g}")


def slot_cases(data: dict) -> dict:
    """Left/right/both/same-label cases built from one real hand, to cover every slot path."""
    frame = data["frames"][0]
    hand = frame["hands"][0]

    def variant(*specs):
        out = copy.deepcopy(frame)
        out["hands"] = []
        for handedness, score, shift in specs:
            points = (np.asarray(hand["landmarks"]) * [1 + shift, 1 + shift, 1]).tolist()
            out["hands"].append({"handedness": handedness, "score": score, "landmarks": points})
        return out

    cases = [
        variant(), variant(("Right", 0.9, 0)), variant(("Left", 0.9, 0)),
        variant(("Left", 0.9, 0), ("Right", 0.8, 0.1)),
        variant(("Left", 0.8, 0), ("Left", 0.9, 0.1)),
        variant(("Right", 0.9, 0), ("Right", 0.9, 0.1)),
    ]
    return {**data, "frames": cases}


def python_output(data: dict) -> list:
    return [
        normalize_frame(
            f["hands"], f["width"], f["height"], data["primaryHand"], data["mirrorLeftToRight"]
        )
        for f in data["frames"]
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("files", nargs="*", type=Path, default=[FIXTURE])
    parser.add_argument("--allow-demo", action="store_true", help="accept demo-synthetic exports")
    args = parser.parse_args()
    sources = ["mediapipe-live", "test-fixture"] + ["demo-synthetic"] * args.allow_demo
    check_layouts()

    failed = False
    for path in args.files:
        try:
            data = load_export(path, sources)
            ours = python_output(data)
            saved = compare(data["frames"], ours, "saved vectors")
            live = compare(run_typescript(data), ours, "current TypeScript")
            check_invariants(data)
            slots = 0.0
            for mirror in (False, True):
                cases = {**slot_cases(data), "mirrorLeftToRight": mirror}
                label = f"slot cases, mirror={mirror}"
                slots = max(slots, compare(run_typescript(cases), python_output(cases), label))
            print(f"PASS {path.name}: {len(ours)} {data['source']} frames, max_abs_diff "
                  f"saved={saved:.2e} current={live:.2e} slots={slots:.2e} (limit {TOLERANCE})")
        except (AssertionError, ValueError, RuntimeError, OSError, KeyError) as error:
            failed = True
            print(f"FAIL {path.name}: {error}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
