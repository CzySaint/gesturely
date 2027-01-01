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
                                   "evaluate", "export_onnx", "finetune_ksl", "align_letters", "preflight")),
    "config/landmark-config.json", "config/metrics.json", "config/prompts/asl-mvp.json", "config/prompts/ksl-starter.json",
]

INTRO = """# Gesturely training

Trains the letter and sign models on real, consented datasets and exports them for the browser.

**Before running:** open both competition pages, `asl-signs` and `asl-fingerspelling`, and accept their rules.
Use a T4 GPU with internet on. Internet is used only to install `onnxruntime`, which Kaggle's image lacks.

The data is CC BY 4.0. Signs: PopSign ASL by Georgia Tech and the Deaf Professional Arts Network. Letters: Google and the
Deaf Professional Arts Network.

Every trial is logged to `ml/experiments.jsonl`. Reported accuracy comes only from signers held out of training.
Built by `ml/kaggle/build_notebook.py`; edit the files in `ml/`, not this notebook."""

SETUP = """import base64, io, json, os, pathlib, subprocess, sys, time, zipfile

WORK = pathlib.Path("/kaggle/working/gesturely")
WORK.mkdir(parents=True, exist_ok=True)
zipfile.ZipFile(io.BytesIO(base64.b64decode(CODE))).extractall(WORK)
os.chdir(WORK)

INPUT = pathlib.Path("/kaggle/input")
for path in sorted([*INPUT.glob("*"), *INPUT.glob("*/*"), *INPUT.glob("competitions/*/*")])[:60]:
    print(path)

def dataset(name):
    for root in (INPUT / name, INPUT / "competitions" / name):
        if (root / "train.csv").exists():
            return str(root)
    raise SystemExit(f"{name} is not attached. Accept its rules at https://www.kaggle.com/competitions/{name}/rules, then run again.")

SIGNS, SPELLING = dataset("asl-signs"), dataset("asl-fingerspelling")
import importlib.util
missing = [name for name in ("onnx", "onnxruntime") if importlib.util.find_spec(name) is None]
if missing:
    print("installing", missing)
    subprocess.run([sys.executable, "-m", "pip", "install", "-q", *missing], check=True)
checked = subprocess.run([sys.executable, "ml/preflight.py", "--signs", SIGNS, "--spelling", SPELLING])
if checked.returncode:
    raise SystemExit("Preflight failed. Its message is above.")

import torch
if not torch.cuda.is_available():
    raise SystemExit("No GPU. Set the accelerator to GPU T4 x2.")
print(torch.cuda.device_count(), "x", torch.cuda.get_device_name(0))"""

TRAIN = """# Signs train on one GPU while letters train on the other, which halves the quota used
data = "/tmp/gesturely-data"  # not saved with the notebook: never publish data derived from the competitions
words = [f"{data}/words-{subset}{z}.npz" for subset in ("holistic83", "holistic118", "holistic130") for z in ("", "-z")]
jobs = {
    "words": [
        *(["ml/data_prep.py", "words", "--kaggle-dir", SIGNS, "--cache", "/tmp/clips", "--subset", pathlib.Path(file).stem.split("-")[1],
           "--use-z" if file.endswith("-z.npz") else "--no-use-z", "--out", file] for file in words),
        ["ml/search.py", "words", "--data", *words, "--folds", "4", "--max-minutes", "420",
         "--signs-dir", SIGNS, "--cache", "/tmp/clips"],
        ["ml/evaluate.py", "words"]],
    "letters": [
        ["ml/align_letters.py", "--kaggle-dir", SPELLING, "--out", f"{data}/aligned.npz"],
        ["ml/data_prep.py", "letters", "--alignments", f"{data}/aligned.npz", "--no-use-z", "--out", f"{data}/letters.npz"],
        ["ml/data_prep.py", "letters", "--alignments", f"{data}/aligned.npz", "--use-z", "--out", f"{data}/letters-z.npz"],
        ["ml/search.py", "letters", "--data", f"{data}/letters.npz", f"{data}/letters-z.npz", "--max-minutes", "180"],
        ["ml/evaluate.py", "letters"]],
}

import threading
failed = {}
def work(name, gpu, steps):
    gpu = str(gpu % torch.cuda.device_count())
    for step in steps:
        print(f"[{name}] {time.strftime('%H:%M')} $ {' '.join(step)[:200]}", flush=True)
        process = subprocess.Popen([sys.executable, "-W", "ignore", *step], env={**os.environ, "CUDA_VISIBLE_DEVICES": gpu},
                                   stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        for line in process.stdout:
            print(f"[{name}] {line}", end="", flush=True)
        if process.wait():
            failed[name] = step[0]
            return

threads = [threading.Thread(target=work, args=(name, gpu, jobs[name])) for gpu, name in enumerate(jobs)]
[t.start() for t in threads]
[t.join() for t in threads]
# One after the other, because both write config/metrics.json
for name in jobs:
    if name not in failed:
        work(name, 0, [["ml/export_onnx.py", name]])
print("failed:", failed or "nothing")"""

PACK = """# Everything the app needs, with paths that match the repository
keep = [*pathlib.Path("public/models").glob("*"), *pathlib.Path("ml/artifacts").glob("*.json"),
        *pathlib.Path("ml/runs").glob("*/*.json"), *pathlib.Path("ml/runs").glob("*/best.pt"),
        pathlib.Path("config/metrics.json"), pathlib.Path("ml/experiments.jsonl")]
with zipfile.ZipFile("/kaggle/working/gesturely-models.zip", "w", zipfile.ZIP_DEFLATED) as bundle:
    for path in keep:
        if path.exists():
            bundle.write(path)
print(pathlib.Path("config/metrics.json").read_text())
if failed:
    raise SystemExit(f"Stopped early: {failed}")"""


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
            cell("code", TRAIN, "train"), cell("code", PACK, "pack"),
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
