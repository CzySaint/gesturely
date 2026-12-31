"""Shared pieces of the training pipeline: datasets, signer splits, metrics and logging."""
from __future__ import annotations

import json
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from sklearn.metrics import confusion_matrix, f1_score
from sklearn.model_selection import GroupKFold

from normalize import CONFIG

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = ROOT / "ml" / "data"
RUNS_DIR = ROOT / "ml" / "runs"
EXPERIMENTS = ROOT / "ml" / "experiments.jsonl"

REAL = "real"
SYNTHETIC = "synthetic-smoke-test"
NO_SIGN = "_"


@dataclass
class Dataset:
    """Normalized sequences. x is [N, T, K, 3]; frames past `length` are zeros."""

    x: np.ndarray
    length: np.ndarray
    y: np.ndarray
    signer: np.ndarray
    hand: np.ndarray  # active hand: Left or Right
    labels: list[str]
    meta: dict

    def __len__(self) -> int:
        return len(self.y)

    def select(self, index) -> "Dataset":
        return Dataset(self.x[index], self.length[index], self.y[index], self.signer[index],
                       self.hand[index], self.labels, self.meta)

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        np.savez_compressed(path, x=self.x.astype(np.float16), length=self.length, y=self.y,
                            signer=self.signer, hand=self.hand,
                            info=json.dumps({"labels": self.labels, "meta": self.meta}))


def load_dataset(path) -> Dataset:
    with np.load(path) as f:
        info = json.loads(str(f["info"]))
        data = Dataset(f["x"], f["length"], f["y"], f["signer"], f["hand"], info["labels"], info["meta"])
    if data.meta["normalizerVersion"] != CONFIG["normalizerVersion"]:
        raise ValueError(f"{path} was made with another normalizer version. Run data_prep.py again.")
    return data


def split_signers(data: Dataset, test_fraction: float = 0.2, seed: int = 0):
    """Hold out whole signers. Test signers are used once, by evaluate.py, never for tuning."""
    signers = np.unique(data.signer)
    if len(signers) < 3:
        raise ValueError(f"Need at least 3 signers to train, tune and test separately, got {len(signers)}")
    count = min(max(1, round(len(signers) * test_fraction)), len(signers) - 2)
    test = np.random.default_rng(seed).permutation(signers)[:count]
    is_test = np.isin(data.signer, test)
    return np.flatnonzero(~is_test), np.flatnonzero(is_test)


def signer_folds(data: Dataset, folds: int):
    """Train/validation splits that never share a signer."""
    folds = min(folds, len(np.unique(data.signer)))
    return list(GroupKFold(folds).split(data.y, groups=data.signer))


def score(logits: np.ndarray, y: np.ndarray, labels: list[str]) -> dict:
    """Metrics on one split. Macro-F1 averages over the classes present in y."""
    order = np.argsort(-logits, axis=1)
    pred = order[:, 0]
    present = np.unique(y)
    per_class = f1_score(y, pred, labels=present, average=None, zero_division=0)
    matrix = confusion_matrix(y, pred, labels=range(len(labels)))
    off = matrix - np.diag(np.diag(matrix))
    pairs = [
        [labels[t], labels[p], int(off[t, p])]
        for t, p in (np.unravel_index(i, off.shape) for i in np.argsort(-off, axis=None)[:10])
        if off[t, p] > 0
    ]
    return {
        "samples": int(len(y)),
        "top1": float((pred == y).mean()),
        "top3": float((order[:, :3] == y[:, None]).any(axis=1).mean()),
        "macroF1": float(per_class.mean()),
        "worstClassF1": float(per_class.min()),
        "worstClass": labels[int(present[per_class.argmin()])],
        "confusedPairs": pairs,
    }


def log_experiment(entry: dict, path: Path = EXPERIMENTS) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    stamp = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with path.open("a") as f:
        f.write(json.dumps({"time": stamp, **entry}) + "\n")
