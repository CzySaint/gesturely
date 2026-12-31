"""Check that the Python and TypeScript normalizers agree.

    python3 ml/parity_test.py                    # the 10-frame fixture
    python3 ml/parity_test.py my-export.json ... # your own /record exports
    python3 ml/parity_test.py --allow-demo x.json

Each file is compared twice: against the vectors the browser saved in it, and against
the current lib/normalizeLandmarks.ts run through Node, with every option on and off.
"""
from __future__ import annotations

import argparse
import copy
import itertools
import json
import subprocess
import sys
from pathlib import Path

import numpy as np

from normalize import CONFIG, check_take, normalize_frame, normalize_hand, resample_indices

HERE = Path(__file__).resolve().parent
FIXTURE = HERE / "fixtures" / "sample_10_frames.json"
TOLERANCE = CONFIG["parityMaxAbsDiff"]
VECTORS = ("vector126", "primary63", "stageA63", "holistic")
METADATA = ("slotPresent", "slotHandedness", "slotConflict", "primaryHandedness", "primaryMirrored")
RESAMPLE_CASES = [(1, 32), (7, 32), (32, 32), (50, 32), (133, 32)]


def run_typescript(frames: list, **options) -> list:
    result = subprocess.run(
        ["node", str(HERE / "run_ts_normalizer.mjs")],
        input=json.dumps({"frames": frames, "options": options}), capture_output=True, text=True,
    )
    if result.returncode != 0:
        raise RuntimeError(f"TypeScript normalizer failed:\n{result.stderr}")
    output = json.loads(result.stdout)
    if output["resampled"] != [resample_indices(*case) for case in RESAMPLE_CASES]:
        raise AssertionError("resampling picks different frames in Python and TypeScript")
    return output["frames"]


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
            if want[key] is None and got[key] is None:
                continue
            a, b = np.asarray(want[key], float), np.asarray(got[key], float)
            if a.shape != b.shape or not (np.isfinite(a).all() and np.isfinite(b).all()):
                raise AssertionError(f"{label}: frame {i} {key} has a bad shape or value")
            worst = max(worst, float(np.abs(a - b).max()))
    if not worst < TOLERANCE:
        raise AssertionError(f"{label}: max_abs_diff {worst:.3g} is not < {TOLERANCE}")
    return worst


def check_config() -> None:
    """The two index maps describe the same physical points, with hands always first."""
    stage = CONFIG["stageB"]
    sources = stage["sourceLayouts"]
    for name, subset in stage["subsets"].items():
        position = 0
        for segment in subset["segments"]:
            if segment["start"] != position:
                raise AssertionError(f"{name}: segment {segment['name']} is not contiguous")
            part = slice(position, position + segment["count"])
            local = [
                [i - sources[key][segment["name"]] for i in subset[f"{key}_to_subset"][part]]
                for key in ("legacy543", "browser553")
            ]
            if local[0] != local[1] or len(set(local[0])) != segment["count"]:
                raise AssertionError(f"{name}: {segment['name']} maps to different points")
            if segment["name"] == "face" and max(local[0]) >= 468:
                raise AssertionError(f"{name}: uses iris points that legacy data lacks")
            position += segment["count"]
        if position != subset["keypoints"]:
            raise AssertionError(f"{name}: keypoints is not {position}")


def check_invariants(frames: list) -> None:
    """Properties of the contract that parity alone would not catch."""
    for frame in frames:
        reordered = {**frame, "hands": frame["hands"][::-1]}
        if not np.array_equal(normalize_frame(frame)["vector126"], normalize_frame(reordered)["vector126"]):
            raise AssertionError("detection order changed the hand slots")
        w, h = frame["width"], frame["height"]
        for hand in frame["hands"]:
            # The same hand, re-expressed as if filmed in a frame with swapped dimensions
            rotated = np.asarray(hand["landmarks"]) * [w / h, h / w, w / h]
            diff = np.abs(normalize_hand(hand["landmarks"], w, h) - normalize_hand(rotated, h, w))
            if not diff.max() < TOLERANCE:
                raise AssertionError(f"portrait/landscape differ by {diff.max():.3g}")


def slot_cases(frames: list) -> list:
    """Left/right/both/same-label cases built from one hand, to cover every slot path."""
    frame = next(f for f in frames if f["hands"])
    hand = frame["hands"][0]

    def variant(*specs):
        out = copy.deepcopy(frame)
        out["hands"] = [
            {
                "handedness": handedness, "score": score,
                "landmarks": (np.asarray(hand["landmarks"]) * [1 + shift, 1 + shift, 1]).tolist(),
            }
            for handedness, score, shift in specs
        ]
        return out

    return [
        variant(), variant(("Right", 0.9, 0)), variant(("Left", 0.9, 0)),
        variant(("Left", 0.9, 0), ("Right", 0.8, 0.1)),
        variant(("Left", 0.8, 0), ("Left", 0.9, 0.1)),
        variant(("Right", 0.9, 0), ("Right", 0.9, 0.1)),
    ]


def torture_cases(frames: list) -> list:
    """Broken tracker output in every shape: both sides must agree and never return NaN."""
    base = next(f for f in frames if f["pose"] and f["face"] and len(f["hands"]) == 2)
    out = [copy.deepcopy(base) for _ in range(2)]  # the same frame twice

    def broken(change):
        frame = copy.deepcopy(base)
        change(frame)
        out.append(frame)

    def put(group, index, value):
        return lambda f: f[group].__setitem__(index, value)

    def hand(index, value, which=0):
        return lambda f: f["hands"][which]["landmarks"].__setitem__(index, value)

    x, y, z = base["hands"][0]["landmarks"][5]
    for value in ([None, y, z], [x, None, z], [x, y, None], None):
        for which in (0, 1):
            broken(hand(5, value, which))
            broken(hand(0, value, which))
    broken(lambda f: f["hands"].clear())
    broken(lambda f: f["hands"].pop(0))
    broken(lambda f: f["hands"].pop(1))
    broken(lambda f: f["hands"][0]["landmarks"].pop())
    broken(lambda f: f["hands"][0].update(score=None))
    broken(lambda f: f["hands"][0].update(landmarks=[[0, 0, 0]] * 21))
    broken(lambda f: hand(9, list(f["hands"][0]["landmarks"][0]))(f))  # palm length zero
    for index in (0, 11, 12):
        for value in ([None, 0.5, 0], [0.5, 0.5, None], None):
            broken(put("pose", index, value))
    broken(lambda f: put("pose", 12, list(f["pose"][11]))(f))  # shoulders in one place
    broken(lambda f: f.update(pose=f["pose"][:20]))
    broken(lambda f: f.update(pose=[]))
    broken(lambda f: f.update(face=[]))
    broken(lambda f: f.update(face=[None] * 478))
    broken(lambda f: f.update(pose=[[0, 0, 0]] * 33, face=[[0, 0, 0]] * 478))
    shapes = [(1080, 1920), (1920, 1080), (720, 720), (1, 4000)]
    return out + [{**copy.deepcopy(f), "width": w, "height": h} for w, h in shapes for f in out]


def check_file(data: dict) -> tuple[float, float]:
    frames = data["frames"]
    saved = compare(frames, [normalize_frame(f) for f in frames], "saved vectors")
    check_invariants(frames)
    everything = frames + slot_cases(frames) + (torture_cases(frames) if data["source"] == "test-fixture" else [])
    current = 0.0
    for primary, mirror, use_z, subset in itertools.chain(
        [(None, None, None, None)],
        zip(("Left", "Right"), (True, False), (True, False), CONFIG["stageB"]["subsets"]),
    ):
        options = {"primaryHand": primary, "mirrorToRightHand": mirror, "useZ": use_z, "subset": subset}
        ours = [normalize_frame(f, primary, mirror, use_z, subset) for f in everything]
        theirs = run_typescript(everything, **{k: v for k, v in options.items() if v is not None})
        current = max(current, compare(theirs, ours, f"current TypeScript {options}"))
    return saved, current


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("files", nargs="*", type=Path, default=[FIXTURE])
    parser.add_argument("--allow-demo", action="store_true", help="accept demo-synthetic takes")
    args = parser.parse_args()
    sources = ["mediapipe-live", "test-fixture"] + ["demo-synthetic"] * args.allow_demo
    check_config()

    failed = False
    for path in args.files:
        try:
            loaded = json.loads(path.read_text())
            for data in loaded.get("takes", [loaded]):
                check_take(data, sources, require_consent=False)
                saved, current = check_file(data)
                print(f"PASS {path.name} [{data['label']}]: {len(data['frames'])} {data['source']} "
                      f"frames, max_abs_diff saved={saved:.2e} current={current:.2e} "
                      f"(limit {TOLERANCE})")
        except (AssertionError, ValueError, RuntimeError, OSError, KeyError) as error:
            failed = True
            print(f"FAIL {path.name}: {error}")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
