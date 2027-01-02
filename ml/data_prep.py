"""Turn landmark datasets into training files (ml/data/*.npz).

    python3 ml/data_prep.py words   --kaggle-dir <asl-signs>            [--takes export.json ...]
    python3 ml/data_prep.py letters --alignments ml/data/aligned.npz    [--takes export.json ...]
    python3 ml/data_prep.py download asl-signs        # needs Kaggle credentials

Words come from Kaggle "asl-signs" (CC BY 4.0) and /record exports. Letters come from
ml/align_letters.py and /record exports, because the Kaggle fingerspelling data labels
whole phrases, not single letters.
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
from collections import Counter
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np

from common import DATA_DIR, REAL, ROOT, SYNTHETIC, Dataset
from normalize import CONFIG, LANDMARKS, check_take, normalize_frame, normalize_subset, resample_indices

LEGACY = CONFIG["stageB"]["sourceLayouts"]["legacy543"]
# Column names of the four landmark groups in the Kaggle files
KAGGLE_TYPES = {"face": "face", "left_hand": "leftHand", "pose": "pose", "right_hand": "rightHand"}
# Every landmark that any subset uses. Clips are read once with these and sliced per subset.
UNION = sorted({i for s in CONFIG["stageB"]["subsets"].values() for i in s["legacy543_to_subset"]})
# J and Z are drawn in the air, so one still frame cannot show them. They belong to Stage B.
MOVING_LETTERS = {"J", "Z"}
# Older versions whose takes are still good, because training normalizes the raw points again.
RECOMPUTED_VERSIONS = {"wrist-palm-aspect-v3"}
ASPECTS = np.exp(np.linspace(np.log(0.4), np.log(2.5), 85))


def load_prompts(language: str) -> list[dict]:
    name = {"asl": "asl-mvp", "ksl": "ksl-starter"}[language]
    return json.loads((ROOT / "config" / "prompts" / f"{name}.json").read_text())["prompts"]


def read_asl_signs(path: Path) -> np.ndarray:
    """One asl-signs Parquet file -> (T, len(UNION), 3)."""
    import pandas as pd

    table = pd.read_parquet(path, columns=["frame", "type", "landmark_index", "x", "y", "z"])
    frames, frame_index = np.unique(table["frame"].to_numpy(), return_inverse=True)
    offsets = table["type"].map({k: LEGACY[v] for k, v in KAGGLE_TYPES.items()}).to_numpy()
    out = np.full((len(frames), LEGACY["total"], 3), np.nan, np.float32)
    out[frame_index, (offsets + table["landmark_index"].to_numpy()).astype(int)] = table[["x", "y", "z"]].to_numpy()
    return out[:, UNION]


def read_signer(root: Path, group, participant, cache: Path | None, workers) -> list[np.ndarray]:
    """All clips of one signer. Thousands of small files are slow to open, so keep a copy."""
    file = cache / f"{participant}.npz" if cache else None
    if file and file.exists():
        with np.load(file) as f:
            if list(f["paths"]) == list(group["path"]):
                return np.split(f["points"], f["ends"][:-1])
    clips = list(workers.map(read_asl_signs, [root / path for path in group["path"]], chunksize=32))
    if file:
        cache.mkdir(parents=True, exist_ok=True)
        np.savez(file, points=np.concatenate(clips), ends=np.cumsum([len(c) for c in clips]), paths=group["path"].to_numpy(str))
    return clips


def hand_present(points: np.ndarray) -> np.ndarray:
    """(T, 2) booleans for left and right in any array whose first 42 points are the hands."""
    return np.isfinite(points[:, : 2 * LANDMARKS, :2]).all(axis=2).reshape(-1, 2, LANDMARKS).all(axis=2)


def estimate_aspect(hands: np.ndarray) -> float:
    """Guess width / height for landmarks stored without their frame size.

    The palm is nearly rigid, so its proportions should not depend on which way it points
    in the image. The right aspect ratio is the one where they vary least. This needs hands
    at many angles, so pass all of a signer's hands: (N, 21, 3), raw coordinates.
    """
    bones = np.array([(0, 5), (0, 17), (5, 17), (0, 9)])
    delta = hands[:, bones[:, 0], :2] - hands[:, bones[:, 1], :2]
    lengths = np.linalg.norm(delta[None] * np.stack([ASPECTS, np.ones_like(ASPECTS)], 1)[:, None, None], axis=-1)
    logs = np.log(np.maximum(lengths, 1e-6))
    ratios = logs - logs.mean(axis=2, keepdims=True)
    return float(ASPECTS[ratios.std(axis=1).sum(axis=1).argmin()])


def shorten(frames: np.ndarray, max_frames: int) -> np.ndarray:
    if len(frames) > max_frames:
        frames = frames[resample_indices(len(frames), max_frames)]
    return frames.astype(np.float16)


def pack(frames: np.ndarray, max_frames: int) -> tuple[np.ndarray, int]:
    """Pad to max_frames, or sample evenly if longer."""
    frames = shorten(frames, max_frames)
    out = np.zeros((max_frames, *frames.shape[1:]), np.float16)
    out[: len(frames)] = frames
    return out, len(frames)


def prepare_words(args) -> Dataset:
    import pandas as pd

    subset = args.subset or CONFIG["stageB"]["activeSubset"]
    index_map = [UNION.index(i) for i in CONFIG["stageB"]["subsets"][subset]["legacy543_to_subset"]]
    rows: list[tuple] = []  # frames, label, signer, active hand

    def add(raw, label, signer, width, height):
        present = hand_present(raw)
        seen = present.any(axis=1)  # the app also drops frames without hands
        if seen.sum() < args.min_frames:
            return False
        frames = shorten(normalize_subset(raw[seen], subset, width, height, args.use_z), args.max_frames)
        active = "Left" if present[:, 0].sum() > present[:, 1].sum() else "Right"
        rows.append((frames, label, signer, active))
        return True

    skipped = Counter()
    if args.kaggle_dir:
        root = Path(args.kaggle_dir)
        table = pd.read_csv(root / "train.csv")
        names = {p["kaggleLabel"]: p["gloss"] for p in load_prompts("asl") if p.get("kaggleLabel")}
        missing = set(names) - set(table["sign"])
        if missing:
            raise ValueError(f"These kaggleLabel values are not in the dataset: {sorted(missing)}")
        if args.all_signs:
            # The app's signs keep their gloss, so a pretrained head can be reused by name.
            names = {sign: names.get(sign, f"kaggle:{sign}") for sign in table["sign"].unique()}
        workers = ProcessPoolExecutor(os.cpu_count())  # starts its processes only when something is not cached
        for participant, group in table.groupby("participant_id"):
            if args.limit_per_signer:
                group = group.sample(min(len(group), args.limit_per_signer), random_state=0)
            # Always read all of a signer's clips, so the frame shape and cache never depend on the word list.
            clips = [clip[:, index_map] for clip in read_signer(root, group, participant, args.cache, workers)]
            if args.aspect:
                aspect = args.aspect
            else:
                hands = np.concatenate([c[:, : 2 * LANDMARKS].reshape(-1, LANDMARKS, 3) for c in clips])
                hands = hands[np.isfinite(hands).all(axis=(1, 2))]
                if len(hands) == 0:
                    continue
                aspect = estimate_aspect(hands[:: -(-len(hands) // 20000)])
            print(f"signer {participant}: {len(clips)} clips, aspect {aspect:.2f}", flush=True)
            for clip, sign in zip(clips, group["sign"]):
                if sign in names and not add(clip, names[sign], f"kaggle-{participant}", aspect, 1.0):
                    skipped["too few frames with hands"] += 1
        workers.shutdown()

    for take, frames in read_takes(args, tracker="words"):
        if take.get("category") in ("letter", "fingerspell_phrase"):
            skipped["fingerspelling, not a word"] += 1
            continue
        outputs = [f for f in frames if f["holistic"] is not None and any(f["slotPresent"])]
        if len(outputs) < args.min_frames:
            skipped["take without body tracking"] += 1
            continue
        clip = shorten(np.stack([f["holistic"].reshape(-1, 3) for f in outputs]), args.max_frames)
        lefts = sum(f["slotPresent"][0] for f in outputs)
        rights = sum(f["slotPresent"][1] for f in outputs)
        rows.append((clip, take["label"], take["metadata"]["signerId"], "Left" if lefts > rights else "Right"))
    return build(rows, args, stage="words", subset=subset, skipped=skipped, label_source="dataset")


def prepare_letters(args) -> Dataset:
    rows = []
    aligned = False
    if args.alignments:
        with np.load(args.alignments) as f:
            use_z = CONFIG["useZ"] if args.use_z is None else args.use_z
            for x, label, signer, hand in zip(f["xz" if use_z else "x"], f["label"], f["signer"], f["hand"]):
                if str(label) not in MOVING_LETTERS:
                    rows.append((x.reshape(1, LANDMARKS, 3), str(label), str(signer), str(hand)))
        # Common letters would otherwise fill most of the data.
        order, seen = np.random.default_rng(0).permutation(len(rows)), Counter()
        rows = [rows[i] for i in order if not seen.update([rows[i][1]]) and seen[rows[i][1]] <= args.per_class]
        aligned = True
    for take, frames in read_takes(args, tracker="letters"):
        if len(take["label"]) != 1 or take["label"] in MOVING_LETTERS:
            continue
        for frame in frames[:: args.take_stride]:
            if any(frame["slotPresent"]):
                rows.append((frame["stageA63"].reshape(1, LANDMARKS, 3), take["label"],
                             take["metadata"]["signerId"], frame["primaryHandedness"]))
    source = "ctc-forced-alignment + recorded" if aligned and args.takes else (
        "ctc-forced-alignment" if aligned else "recorded")
    return build(rows, args, stage="letters", subset=None, skipped=Counter(), label_source=source)


def _takes_in(path: Path):
    """A /record export holds all takes in one JSON object, a /review export has one take per line."""
    if path.suffix == ".jsonl":
        with path.open() as lines:
            yield from (json.loads(line) for line in lines if line.strip())
    else:
        data = json.loads(path.read_text())
        yield from data.get("takes", [data])


def read_takes(args, tracker: str):
    """Yields (take, normalized frames) for each consented real recording."""
    allowed = ("mediapipe-live", "test-fixture") if args.smoke_test else ("mediapipe-live",)
    for path in args.takes:
        for take in _takes_in(Path(path)):
            if take.get("normalizerVersion") in RECOMPUTED_VERSIONS:
                take = {**take, "normalizerVersion": CONFIG["normalizerVersion"]}
            check_take(take, allowed, require_consent=not args.smoke_test)
            # Clips from /contribute are tracked with the whole body, so they also hold what letters need.
            usable = {tracker, "words"} if len(take["label"]) == 1 else {tracker}
            if take["language"] == args.language and take.get("tracker") in usable:
                yield take, [normalize_frame(f, use_z=args.use_z, subset=args.subset) for f in take["frames"]]


def build(rows, args, stage, subset, skipped, label_source) -> Dataset:
    if not rows:
        raise SystemExit("No usable recordings found")
    frames, names, signers, hands = zip(*rows)
    labels = sorted(set(names))
    lookup = {label: i for i, label in enumerate(labels)}
    # All 250 signs are several GB, so pad into one half-precision array instead of stacking copies.
    x = np.zeros((len(rows), args.max_frames if stage == "words" else 1, *frames[0].shape[1:]), np.float16)
    for i, clip in enumerate(frames):
        x[i, : len(clip)] = clip
    data = Dataset(
        x=x,
        length=np.array([len(clip) for clip in frames]),
        y=np.array([lookup[name] for name in names]),
        signer=np.array(signers),
        hand=np.array(hands),
        labels=labels,
        meta={
            "stage": stage, "subset": subset, "useZ": CONFIG["useZ"] if args.use_z is None else args.use_z,
            "language": args.language, "normalizerVersion": CONFIG["normalizerVersion"],
            "labelSource": label_source, "trainingData": SYNTHETIC if args.smoke_test else REAL,
        },
    )
    print(json.dumps(audit(data, skipped), indent=2))
    return data


def audit(data: Dataset, skipped: Counter) -> dict:
    counts = Counter(data.labels[i] for i in data.y)
    signers_per_label = {label: len(set(data.signer[data.y == i])) for i, label in enumerate(data.labels)}
    return {
        "samples": len(data), "labels": len(data.labels), "signers": len(set(data.signer)),
        "smallestClasses": counts.most_common()[:-6:-1],
        "labelsWithOneSigner": [label for label, n in signers_per_label.items() if n < 2],
        "leftHanded": round(float((data.hand == "Left").mean()), 3),
        "medianFrames": float(np.median(data.length)),
        "skipped": dict(skipped), **data.meta,
    }


def download(name: str) -> None:
    """Uses the official Kaggle CLI. Accept the competition rules on kaggle.com first."""
    target = DATA_DIR / name
    target.mkdir(parents=True, exist_ok=True)
    subprocess.run(["kaggle", "competitions", "download", "-c", name, "-p", str(target)], check=True)
    print(f"Unzip the archive inside {target}")


def parser() -> argparse.ArgumentParser:
    root = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = root.add_subparsers(dest="stage", required=True)
    fetch = commands.add_parser("download")
    fetch.add_argument("name", choices=["asl-signs", "asl-fingerspelling"])
    for stage in ("words", "letters"):
        p = commands.add_parser(stage)
        p.add_argument("--takes", nargs="*", default=[], help="exports from /record (.json) or /review (.jsonl)")
        p.add_argument("--language", choices=CONFIG["supportedLanguages"], default="asl")
        p.add_argument("--use-z", action=argparse.BooleanOptionalAction, default=None, help="ablation")
        p.add_argument("--subset", choices=list(CONFIG["stageB"]["subsets"]), default=None)
        p.add_argument("--out", type=Path, default=DATA_DIR / f"{stage}.npz")
        p.add_argument("--smoke-test", action="store_true", help="mark the output as synthetic")
        if stage == "words":
            p.add_argument("--kaggle-dir")
            p.add_argument("--cache", type=Path, help="folder that keeps decoded clips between runs")
            p.add_argument("--all-signs", action="store_true", help="all 250 signs, to pretrain an encoder")
            p.add_argument("--aspect", type=float, help="width / height, instead of estimating it")
            p.add_argument("--max-frames", type=int, default=64)
            p.add_argument("--min-frames", type=int, default=6)
            p.add_argument("--limit-per-signer", type=int)
        else:
            p.add_argument("--alignments", type=Path)
            p.add_argument("--per-class", type=int, default=8000, help="most aligned examples of one letter")
            p.add_argument("--take-stride", type=int, default=3, help="neighbouring frames are near copies")
    return root


def main(argv=None) -> None:
    args = parser().parse_args(argv)
    if args.stage == "download":
        return download(args.name)
    data = prepare_words(args) if args.stage == "words" else prepare_letters(args)
    data.save(args.out)
    print(f"wrote {args.out}")


if __name__ == "__main__":
    main()
