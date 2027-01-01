"""Check the machine, both Kaggle datasets and the landmark maps before spending GPU hours.

    python3 ml/preflight.py --signs <asl-signs> --spelling <asl-fingerspelling>

Stops with one clear message if anything is not exactly as the pipeline expects.
"""
from __future__ import annotations

import argparse
import json
import os
import shutil
import subprocess
from pathlib import Path

import numpy as np

from data_prep import KAGGLE_TYPES, LEGACY, UNION, load_prompts, read_asl_signs
from export_onnx import deployment_cost
from models import LETTER_MODELS, WORD_MODELS, build_model
from normalize import CONFIG, LANDMARKS
from train import frames_for

COUNTS = {"face": 468, "left_hand": 21, "pose": 33, "right_hand": 21}


def need(condition, message: str) -> None:
    if not condition:
        raise SystemExit(f"\nPREFLIGHT FAILED: {message}")


def machine() -> None:
    if shutil.which("nvidia-smi"):
        subprocess.run(["nvidia-smi"], check=False)
    else:
        print("No NVIDIA GPU")
    memory = Path("/proc/meminfo")
    if memory.exists():
        print(memory.read_text().splitlines()[0])
    print(f"{os.cpu_count()} CPU cores, {shutil.disk_usage('.').free / 1e9:.0f} GB free disk")


def check_maps() -> None:
    """The training data has 543 points and no irises, the browser tracker has 553."""
    browser = CONFIG["stageB"]["sourceLayouts"]["browser553"]
    need(LEGACY == {"face": 0, "leftHand": 468, "pose": 489, "rightHand": 522, "total": 543}, f"legacy layout {LEGACY}")
    need(browser == {"face": 0, "pose": 478, "leftHand": 511, "rightHand": 532, "total": 553}, f"browser layout {browser}")

    def name(layout, index, face):
        sizes = {"face": face, "leftHand": 21, "pose": 33, "rightHand": 21}
        return next((g, index - layout[g]) for g in sizes if layout[g] <= index < layout[g] + sizes[g])

    for subset, maps in CONFIG["stageB"]["subsets"].items():
        old = [name(LEGACY, i, 468) for i in maps["legacy543_to_subset"]]
        new = [name(browser, i, 478) for i in maps["browser553_to_subset"]]
        need(old == new and len(set(old)) == len(old), f"{subset} points differ between training and browser")
        for segment in maps["segments"]:
            groups = {g for g, _ in old[segment["start"]:segment["start"] + segment["count"]]}
            need(groups == {segment["name"]}, f"{subset} segment {segment['name']} holds {groups}")
        print(f"{subset}: {len(old)} points match between the 543 and 553 layouts")


def check_exports() -> None:
    """Prove that this machine's PyTorch can export every candidate before training any of them."""
    import onnx
    import onnxruntime
    import torch

    print(f"torch {torch.__version__}, onnx {onnx.__version__}, onnxruntime {onnxruntime.__version__}")
    most = max(s["keypoints"] for s in CONFIG["stageB"]["subsets"].values())
    for stage, names, points in (("letters", LETTER_MODELS, LANDMARKS), ("words", WORD_MODELS, most)):
        for name in names:
            try:
                cost = deployment_cost(build_model(name, 39, True, points, frames_for(stage), motion=2), stage, points)
            except Exception as error:
                need(False, f"{name} cannot be exported: {error}")
            print(f"{stage} {name}: {cost['parameters'] / 1e6:.2f} M parameters, INT8 {cost['int8Bytes'] / 1e6:.2f} MB, {cost['int8CpuMs']:.1f} ms")


def check_signs(root: Path) -> None:
    import pandas as pd
    import pyarrow.parquet as pq

    need((root / "train.csv").exists(), f"asl-signs is not attached at {root}. Accept its rules and add it as an input.")
    table = pd.read_csv(root / "train.csv")
    need({"path", "participant_id", "sequence_id", "sign"} <= set(table), f"asl-signs train.csv has {list(table)}")
    first = root / table["path"].iloc[0]
    schema = pq.read_schema(first)
    print("asl-signs:", len(table), "clips,", table["sign"].nunique(), "signs,", table["participant_id"].nunique(),
          "signers\n", {n: str(schema.field(n).type) for n in schema.names})
    need({"frame", "type", "landmark_index", "x", "y", "z"} <= set(schema.names), f"{first} has {schema.names}")
    rows = pd.read_parquet(first, columns=["frame", "type", "landmark_index"])
    sizes = rows[rows["frame"] == rows["frame"].iloc[0]].groupby("type")["landmark_index"].agg(["count", "min", "max"])
    found = {t: tuple(map(int, r)) for t, r in zip(sizes.index, sizes.to_numpy())}
    need(found == {t: (n, 0, n - 1) for t, n in COUNTS.items()} and set(found) == set(KAGGLE_TYPES), f"landmark groups are {found}")
    need(read_asl_signs(first).shape[1:] == (len(UNION), 3), "reading a clip gave the wrong shape")
    prompts = load_prompts("asl")
    wanted = {p["kaggleLabel"]: p["gloss"] for p in prompts if p.get("kaggleLabel")}
    counts = table["sign"].value_counts()
    need(set(wanted) <= set(counts.index), f"not in the dataset: {sorted(set(wanted) - set(counts.index))}")
    print("Training classes:", {gloss: int(counts[label]) for label, gloss in wanted.items()})
    print("In the app's word list but not in this dataset:",
          [p["gloss"] for p in prompts if p["category"] != "alphabet" and not p.get("kaggleLabel")])


def check_spelling(root: Path) -> None:
    import pandas as pd
    import pyarrow.parquet as pq

    need((root / "train.csv").exists(), f"asl-fingerspelling is not attached at {root}. Accept its rules and add it as an input.")
    table = pd.read_csv(root / "train.csv")
    need({"path", "file_id", "sequence_id", "participant_id", "phrase"} <= set(table), f"asl-fingerspelling train.csv has {list(table)}")
    schema = pq.read_schema(root / table["path"].iloc[0])
    expected = {f"{axis}_{kind}_{i}" for kind, n in COUNTS.items() for i in range(n) for axis in "xyz"}
    need(expected <= set(schema.names), f"missing columns such as {sorted(expected - set(schema.names))[:3]}")
    letters = json.loads((root / "character_to_prediction_index.json").read_text())
    need(set("abcdefghijklmnopqrstuvwxyz") <= set(letters), "the character list has no a-z")
    print("asl-fingerspelling:", len(table), "phrases,", table["participant_id"].nunique(), "signers,",
          table["path"].nunique(), "files,", len(expected), "landmark columns")


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--signs", type=Path, required=True)
    parser.add_argument("--spelling", type=Path, required=True)
    args = parser.parse_args(argv)
    np.set_printoptions(precision=3)
    machine()
    check_maps()
    check_exports()
    check_signs(args.signs)
    check_spelling(args.spelling)
    print("PREFLIGHT PASSED")


if __name__ == "__main__":
    main()
