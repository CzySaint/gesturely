"""Bounded model search. Logs every trial to ml/experiments.jsonl.

    python3 ml/search.py words --data ml/data/words-83.npz ml/data/words-130.npz --max-minutes 240

1. Screen every model on every data file (feature set) with one signer fold.
2. Compare the best few with several folds and two augmentation strengths.
3. Keep the best mean macro-F1 on unseen signers among models that fit the size and speed
   limits, train it once more and save it to ml/runs/<stage>.
The test signers are never used here.
"""
from __future__ import annotations

import argparse
import json
import statistics
import tempfile
import time
from collections import defaultdict
from dataclasses import asdict, replace
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier

from common import DATA_DIR, EXPERIMENTS, RUNS_DIR, load_dataset, log_experiment, score, signer_folds, split_signers
from export_onnx import cpu_milliseconds, export
from models import LETTER_MODELS, WORD_MODELS
from train import TrainConfig, frames_for, save_run, train_model

# Letters run on every frame, words once per sign.
LIMITS = {"letters": {"bytes": 2_000_000, "ms": 5.0}, "words": {"bytes": 20_000_000, "ms": 50.0}}


def deployment_cost(model, stage: str, keypoints: int) -> dict:
    with tempfile.TemporaryDirectory() as folder:
        path = Path(folder) / "model.onnx"
        shape = (1, frames_for(stage), keypoints, 3)
        export(model, shape, path)
        return {"parameters": sum(p.numel() for p in model.parameters()), "onnxBytes": path.stat().st_size,
                "cpuMs": cpu_milliseconds(path, shape)}


def forest_baseline(train, val) -> dict:
    """A reference point only: forests are not exported to the browser."""
    x = lambda d: d.x[np.arange(len(d)), 0].reshape(len(d), -1).astype(np.float32)
    forest = RandomForestClassifier(200, max_depth=24, n_jobs=-1, random_state=0).fit(x(train), train.y)
    scores = np.full((len(val), len(train.labels)), -1.0)
    scores[:, forest.classes_] = forest.predict_proba(x(val))
    return score(scores, val.y, val.labels)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--data", type=Path, nargs="+")
    parser.add_argument("--max-minutes", type=float, default=240)
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--folds", type=int, default=3)
    parser.add_argument("--finalists", type=int, default=3)
    parser.add_argument("--log", type=Path, default=EXPERIMENTS)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    stage, limits = args.stage, LIMITS[args.stage]
    deadline = time.time() + args.max_minutes * 60

    pools, full = {}, {}
    for path in args.data or [DATA_DIR / f"{stage}.npz"]:
        data = load_dataset(path)
        if data.meta["stage"] != stage:
            parser.error(f"{path} holds {data.meta['stage']} data")
        # The split depends only on the signer names, so every file holds out the same people.
        full[path], pools[path] = data, data.select(split_signers(data)[0])
    if len({tuple(np.unique(d.signer)) for d in full.values()}) > 1:
        parser.error("The data files contain different signers, so their results cannot be compared")

    results = defaultdict(list)
    costs = {}

    def trial(path, config: TrainConfig, fold: int, kind: str):
        pool = pools[path]
        fit, val = signer_folds(pool, args.folds)[fold]
        model, metrics = train_model(pool.select(fit), pool.select(val), config, deadline=deadline)
        cost = deployment_cost(model.cpu(), stage, pool.x.shape[2])
        fits = cost["onnxBytes"] <= limits["bytes"] and cost["cpuMs"] <= limits["ms"]
        log_experiment({"kind": kind, "stage": stage, "features": Path(path).stem, "useZ": pool.meta["useZ"],
                        "subset": pool.meta["subset"], "trainingData": pool.meta["trainingData"], "fold": fold,
                        **asdict(config), **metrics, **cost, "fitsLimits": fits}, args.log)
        print(f"{kind} {Path(path).stem} {config.model} aug={config.augmentation} fold={fold} "
              f"macroF1={metrics['macroF1']:.3f} {cost['onnxBytes'] / 1000:.0f} kB {cost['cpuMs']:.2f} ms", flush=True)
        key = (path, config.model, config.augmentation)
        results[key].append(metrics["macroF1"])
        costs[key] = fits
        return model, metrics, val

    names = LETTER_MODELS if stage == "letters" else WORD_MODELS
    base = TrainConfig(next(iter(names)), epochs=args.epochs)
    if stage == "letters":
        for path, pool in pools.items():
            fit, val = signer_folds(pool, args.folds)[0]
            log_experiment({"kind": "baseline", "stage": stage, "features": Path(path).stem, "model": "random-forest",
                            "trainingData": pool.meta["trainingData"], **forest_baseline(pool.select(fit), pool.select(val))}, args.log)
    for path in pools:
        for name in names:
            if time.time() < deadline:
                trial(path, replace(base, model=name), 0, "screen")

    finalists = sorted((k for k in results if costs[k]), key=lambda k: -results[k][0])[: args.finalists]
    if not finalists:
        raise SystemExit("No model fits the size and speed limits")
    for path, name, _ in finalists:
        for strength in (1.0, 0.5):
            for fold in range(min(args.folds, len(np.unique(pools[path].signer)))):
                if time.time() < deadline and not (strength == 1.0 and fold == 0):
                    trial(path, replace(base, model=name, augmentation=strength), fold, "compare")

    # Prefer settings tested on more folds: a single lucky fold is weak evidence.
    folds_done = max(len(v) for v in results.values())
    complete = [k for k in results if costs[k] and len(results[k]) == folds_done] or finalists
    winner = max(complete, key=lambda k: statistics.mean(results[k]))
    path, name, strength = winner
    config = replace(base, model=name, augmentation=strength)
    # The final fit always completes, even past the time limit.
    deadline = None
    model, metrics, val = trial(path, config, 0, "final")
    folder = args.out or RUNS_DIR / stage
    save_run(folder, model, config, full[path], path, np.unique(pools[path].signer[val]))
    summary = {"model": name, "features": Path(path).stem, "augmentation": strength, "folds": folds_done,
               "meanMacroF1": statistics.mean(results[winner]), "trials": sum(map(len, results.values()))}
    (folder / "search.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
