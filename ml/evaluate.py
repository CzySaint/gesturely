"""Test the saved model on signers it has never seen, and calibrate its confidence.

    python3 ml/evaluate.py words

The temperature and commit threshold are fitted on signers the predicting model had not seen. The test signers are
used only for the reported numbers. Writes evaluation.json, confusion-matrix.json and
top-confused-pairs.json to ml/runs/<stage>.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from sklearn.linear_model import RidgeClassifier
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

from common import RUNS_DIR, Dataset, load_dataset, score, split_signers
from normalize import resample_indices
from train import load_run, predict

TARGET_PRECISION = 0.95
# Letters that are easy to confuse: ASL fists, and T/X/S as reported for KSL fingerspelling
WATCHED = {"asl": "MNSTA", "ksl": "TXS"}


def softmax(logits):
    z = logits - logits.max(axis=1, keepdims=True)
    return np.exp(z) / np.exp(z).sum(axis=1, keepdims=True)


def fit_temperature(logits, y) -> float:
    grid = np.exp(np.linspace(np.log(0.25), np.log(8), 120))
    losses = [-np.log(softmax(logits / t)[np.arange(len(y)), y] + 1e-12).mean() for t in grid]
    return float(grid[int(np.argmin(losses))])


def fit_threshold(probabilities, y) -> tuple[float, bool]:
    """Lowest confidence at which accepted answers reach the target precision."""
    confidence, correct = probabilities.max(axis=1), probabilities.argmax(axis=1) == y
    for threshold in np.arange(0.3, 0.991, 0.01):
        accepted = confidence >= threshold
        if accepted.sum() >= 20 and correct[accepted].mean() >= TARGET_PRECISION:
            return round(float(threshold), 2), True
    return 0.99, False


def calibration_error(probabilities, y, bins: int = 10) -> float:
    confidence, correct = probabilities.max(axis=1), probabilities.argmax(axis=1) == y
    bucket = np.minimum((confidence * bins).astype(int), bins - 1)
    return float(sum(abs(confidence[bucket == b].mean() - correct[bucket == b].mean()) * (bucket == b).mean()
                     for b in np.unique(bucket)))


def baseline(train: Dataset, test: Dataset) -> dict:
    """A plain linear classifier on 8 frames. A network that cannot beat it is not worth shipping."""
    def features(data):
        frames = 1 if data.meta["stage"] == "letters" else 8
        picked = [x[resample_indices(int(n), frames)].ravel() for x, n in zip(data.x, data.length)]
        return np.stack(picked).astype(np.float32)

    model = make_pipeline(StandardScaler(), RidgeClassifier(alpha=100.0)).fit(features(train), train.y)
    values = model.decision_function(features(test))
    if values.ndim == 1:
        values = np.stack([-values, values], 1)
    logits = np.full((len(test), len(train.labels)), -np.inf)
    logits[:, model.classes_] = values
    result = score(logits, test.y, test.labels)
    return {k: result[k] for k in ("top1", "top3", "macroF1")}


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--run", type=Path)
    args = parser.parse_args(argv)
    folder = args.run or RUNS_DIR / args.stage
    model, run = load_run(folder)
    data = load_dataset(run["data"])
    if data.labels != run["labels"]:
        raise ValueError("The data file changed after training. Train again.")
    pool_index, test_index = split_signers(data)
    pool, test = data.select(pool_index), data.select(test_index)
    with np.load(folder / "unseen.npz") as f:
        unseen_logits, unseen_y = f["logits"], f["y"]
    temperature = fit_temperature(unseen_logits, unseen_y)
    threshold, reached = fit_threshold(softmax(unseen_logits / temperature), unseen_y)

    logits = predict(model, test)[0]
    probabilities = softmax(logits / temperature)
    pred = logits.argmax(axis=1)
    metrics = score(logits, test.y, test.labels)
    accepted = probabilities.max(axis=1) >= threshold
    per_signer = {str(s): score(logits[test.signer == s], test.y[test.signer == s], test.labels)["macroF1"]
                  for s in np.unique(test.signer)}
    hands = {h: {"samples": int((test.hand == h).sum()), "top1": float((pred == test.y)[test.hand == h].mean())}
             for h in np.unique(test.hand)}
    index = {label: i for i, label in enumerate(test.labels)}
    watched = [w for w in WATCHED[data.meta["language"]] if w in index]
    matrix = np.zeros((len(test.labels),) * 2, int)
    np.add.at(matrix, (test.y, pred), 1)
    result = {
        **metrics, **data.meta,
        "testSigners": sorted(per_signer), "signers": len(per_signer), "trainingSigners": len(np.unique(pool.signer)),
        "top1ToTop3Gap": metrics["top3"] - metrics["top1"],
        "perSignerMacroF1": per_signer,
        "signerSpread": max(per_signer.values()) - min(per_signer.values()),
        "byActiveHand": hands,
        "temperature": temperature, "calibrationError": calibration_error(probabilities, test.y),
        "threshold": threshold, "thresholdReachedTarget": reached,
        "acceptedShare": float(accepted.mean()),
        "acceptedPrecision": float((pred == test.y)[accepted].mean()) if accepted.any() else None,
        "baseline": baseline(pool, test),
        "watchedConfusions": {a: {b: int(matrix[index[a], index[b]]) for b in watched} for a in watched},
        "labels": test.labels, "confusionMatrix": matrix.tolist(),
    }
    (folder / "evaluation.json").write_text(json.dumps(result) + "\n")
    (folder / "confusion-matrix.json").write_text(
        json.dumps({"labels": test.labels, "rows": "true sign", "columns": "predicted sign", "matrix": matrix.tolist()}) + "\n")
    (folder / "top-confused-pairs.json").write_text(json.dumps(
        [{"true": t, "predicted": p, "count": n} for t, p, n in metrics["confusedPairs"]], indent=2) + "\n")
    print(json.dumps({k: v for k, v in result.items() if k not in ("confusionMatrix", "labels")}, indent=2))


if __name__ == "__main__":
    main()
