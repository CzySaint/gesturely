"""Pack the training code into one Kaggle notebook. Rerun after changing ml/ or config/.

    python3 ml/kaggle/build_notebook.py --user YOUR_KAGGLE_USERNAME
    python3 ml/kaggle/build_notebook.py --check    # is the committed notebook up to date?
"""
from __future__ import annotations

import argparse
import base64
import io
import json
import re
import sys
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
NOTEBOOK = HERE / "train_gesturely.ipynb"
METADATA = HERE / "kernel-metadata.json"
SOURCES = [
    *(f"ml/{name}.py" for name in ("normalize", "common", "data_prep", "augment", "models", "train", "search",
                                   "evaluate", "export_onnx", "finetune_ksl", "align_letters")),
    "config/landmark-config.json", "config/metrics.json", "config/prompts/asl-mvp.json", "config/prompts/ksl-starter.json",
]

INTRO = """# Gesturely training

Trains the letter and sign models on real, consented datasets and exports them for the browser.

**Before running:** open both competition pages, `asl-signs` and `asl-fingerspelling`, and accept their rules.
Use a T4 GPU with internet on. The data is CC BY 4.0: credit Google / the Deaf Professional Arts Network.

Every trial is logged to `ml/experiments.jsonl`. Reported accuracy comes only from signers held out of training.
Built by `ml/kaggle/build_notebook.py`; edit the files in `ml/`, not this notebook."""

SETUP = """import base64, io, json, os, pathlib, subprocess, sys, zipfile

WORK = pathlib.Path("/kaggle/working/gesturely")
WORK.mkdir(parents=True, exist_ok=True)
zipfile.ZipFile(io.BytesIO(base64.b64decode(CODE))).extractall(WORK)
os.chdir(WORK)
subprocess.run([sys.executable, "-m", "pip", "install", "-q", "onnx", "onnxruntime"], check=True)

def run(*args):
    print("$", *args, flush=True)
    subprocess.run([sys.executable, *map(str, args)], check=True)

def dataset(name):
    for root in (pathlib.Path("/kaggle/input") / name, pathlib.Path("/kaggle/input/competitions") / name):
        if (root / "train.csv").exists():
            return root
    raise SystemExit(f"{name} is not attached. Accept its rules, then add it as an input.")

import torch
print("GPU:", torch.cuda.get_device_name(0) if torch.cuda.is_available() else "none - stop and switch on a T4")"""

WORDS = """# Signs: compare two keypoint sets, with and without depth
signs = dataset("asl-signs")
files = []
for subset in ("holistic83", "holistic130"):
    for z in ("--no-use-z", "--use-z"):
        files.append(f"ml/data/words-{subset}{'' if 'no' in z else '-z'}.npz")
        run("ml/data_prep.py", "words", "--kaggle-dir", signs, "--subset", subset, z, "--out", files[-1])
run("ml/search.py", "words", "--data", *files, "--max-minutes", 210)
run("ml/evaluate.py", "words")
run("ml/export_onnx.py", "words")"""

LETTERS = """# Letters: find single letters inside spelled phrases, then train on them
spelling = dataset("asl-fingerspelling")
run("ml/align_letters.py", "--kaggle-dir", spelling, "--out", "ml/data/aligned.npz")
run("ml/data_prep.py", "letters", "--alignments", "ml/data/aligned.npz")
run("ml/search.py", "letters", "--max-minutes", 90)
run("ml/evaluate.py", "letters")
run("ml/export_onnx.py", "letters")"""

PACK = """# Everything the app needs, with paths that match the repository
keep = [*pathlib.Path("public/models").glob("*"), *pathlib.Path("ml/artifacts").glob("*.json"),
        *pathlib.Path("ml/runs").glob("*/*.json"), *pathlib.Path("ml/runs").glob("*/best.pt"),
        pathlib.Path("config/metrics.json"), pathlib.Path("ml/experiments.jsonl")]
with zipfile.ZipFile("/kaggle/working/gesturely-models.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
    for path in keep:
        bundle.write(path)
print(pathlib.Path("config/metrics.json").read_text())"""


def bundle() -> str:
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_STORED) as archive:
        for name in SOURCES:
            # A fixed date makes the notebook identical when the code is.
            archive.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), (ROOT / name).read_bytes())
    return base64.b64encode(buffer.getvalue()).decode()


def cell(kind: str, text: str, name: str) -> dict:
    base = {"cell_type": kind, "id": name, "metadata": {}, "source": text.splitlines(keepends=True)}
    return base if kind == "markdown" else {**base, "execution_count": None, "outputs": []}


def notebook() -> str:
    return json.dumps({
        "cells": [
            cell("markdown", INTRO, "intro"), cell("code", f'CODE = "{bundle()}"', "code"), cell("code", SETUP, "setup"),
            cell("code", WORDS, "words"), cell("code", LETTERS, "letters"), cell("code", PACK, "pack"),
        ],
        "metadata": {"kernelspec": {"display_name": "Python 3", "language": "python", "name": "python3"},
                     "language_info": {"name": "python"}},
        "nbformat": 4, "nbformat_minor": 5,
    }, indent=1) + "\n"


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--user", default="YOUR_KAGGLE_USERNAME")
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if args.check:
        fresh = NOTEBOOK.exists() and NOTEBOOK.read_text() == notebook()
        print("notebook is up to date" if fresh else "notebook is out of date: run ml/kaggle/build_notebook.py")
        return 0 if fresh else 1
    if not re.fullmatch(r"[A-Za-z0-9_-]+", args.user):
        parser.error("that is not a Kaggle username")
    NOTEBOOK.write_text(notebook())
    METADATA.write_text(json.dumps({
        "id": f"{args.user}/gesturely-train", "title": "Gesturely Train", "code_file": NOTEBOOK.name,
        "language": "python", "kernel_type": "notebook", "is_private": True, "enable_gpu": True,
        "enable_internet": True, "machine_shape": "NvidiaTeslaT4", "dataset_sources": [],
        "competition_sources": ["asl-signs", "asl-fingerspelling"], "kernel_sources": [], "model_sources": [],
    }, indent=2) + "\n")
    print(f"wrote {NOTEBOOK.name} and {METADATA.name}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
