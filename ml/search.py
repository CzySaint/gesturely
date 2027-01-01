"""Bounded model search. Logs every trial to ml/experiments.jsonl.

    python3 ml/search.py words --data ml/data/words-*.npz --max-minutes 240

Every option is trained once per signer fold, so each training signer is scored by a model that
never saw them. One question at a time, always starting from the best answer so far:

1. Features: which landmarks, depth or not, and (words) positions, velocity, acceleration.
2. Model: a linear or pooling baseline, then larger tiers.
3. Recipe: weaker or stronger augmentation.
4. Words with --signs-dir: first learn all 250 signs, including one larger model.

A larger model wins only if it is clearly better for the same unseen signers (see promote()).
The winner is trained again on all training signers. The test signers are never used here.
"""
from __future__ import annotations

import argparse
import json
import time
from dataclasses import asdict, dataclass, field, replace
from pathlib import Path

import numpy as np
from sklearn.ensemble import RandomForestClassifier

import data_prep
from common import DATA_DIR, EXPERIMENTS, RUNS_DIR, SYNTHETIC, load_dataset, log_experiment, score, signer_folds, split_signers
from export_onnx import deployment_cost
from models import LETTER_MODELS, TIERS, WORD_MODELS
from train import TrainConfig, fit, save_run

# Download size of the INT8 file. Speed is logged but not a limit here, because the other
# training job shares this machine's processor.
MAX_BYTES = {"letters": 2_000_000, "words": 15_000_000}
START = {"letters": "mlp-128x128", "words": "conv-transformer-1"}
# A model this much larger counts as larger, and must then win by at least MIN_GAIN.
LARGER = 1.1
MIN_GAIN = 0.01


@dataclass
class Result:
    path: Path
    config: TrainConfig
    parameters: int
    fits: bool
    per_signer: dict = field(default_factory=dict)  # top-1 of each unseen signer
    folds: list = field(default_factory=list)  # metrics of each fold
    logits: list = field(default_factory=list)
    truth: list = field(default_factory=list)

    @property
    def top1(self) -> float:
        return float(np.mean(list(self.per_signer.values())))


def advantage(a: Result, b: Result) -> tuple[float, float]:
    """How much better a is than b for the same signers: (mean, standard error)."""
    gains = np.array([a.per_signer[s] - b.per_signer[s] for s in b.per_signer])
    return float(gains.mean()), float(gains.std(ddof=1) / len(gains) ** 0.5) if len(gains) > 1 else 0.0


def promote(results: list[Result]) -> Result:
    """Start from the smallest model. A larger one replaces it only if its gain is above both
    MIN_GAIN and the noise between signers. Among models of similar size the best mean wins."""
    winner, *others = sorted((r for r in results if r.fits), key=lambda r: r.parameters)
    for other in others:
        gain, error = advantage(other, winner)
        if gain > (max(MIN_GAIN, error) if other.parameters > LARGER * winner.parameters else 0):
            winner = other
    return winner


def forest_baseline(train, val) -> dict:
    """A reference point only: forests are not exported to the browser."""
    x = lambda d: d.x[:, 0].reshape(len(d), -1).astype(np.float32)
    forest = RandomForestClassifier(200, max_depth=24, min_samples_leaf=5, n_jobs=2, random_state=0).fit(x(train), train.y)
    scores = np.full((len(val), len(train.labels)), -1.0)
    scores[:, forest.classes_] = forest.predict_proba(x(val))
    return score(scores, val.y, val.labels)


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--data", type=Path, nargs="+")
    parser.add_argument("--max-minutes", type=float, default=240)
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--pretrain-epochs", type=int, default=30)
    parser.add_argument("--folds", type=int, default=3)
    parser.add_argument("--signs-dir", help="asl-signs folder, to also try learning all 250 signs first")
    parser.add_argument("--cache", type=Path, help="decoded clips kept by data_prep.py")
    parser.add_argument("--log", type=Path, default=EXPERIMENTS)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    stage = args.stage
    deadline = time.time() + args.max_minutes * 60

    pools, full = {}, {}
    for path in args.data or [DATA_DIR / f"{stage}.npz"]:
        data = load_dataset(path)
        if data.meta["stage"] != stage:
            parser.error(f"{path} holds {data.meta['stage']} data")
        full[path], pools[path] = data, data.select(split_signers(data)[0])
    if len({(len(d), *np.unique(d.signer)) for d in full.values()}) > 1:
        parser.error("The data files contain different clips or signers, so their results cannot be compared")

    results: dict[tuple, Result] = {}
    wide: dict[Path, object] = {}
    costs: dict[tuple, dict] = {}
    slowest = 0.0

    def run(question: str, path: Path, config: TrainConfig) -> Result | None:
        """Train one option on every fold. None if it failed or time ran out."""
        nonlocal slowest
        if (path, config) in results:
            return results[path, config]
        pool, result = pools[path], None
        for fold, (fitted, val_index) in enumerate(signer_folds(pool, args.folds)):
            if time.time() + slowest > deadline:
                print(f"No time left for {config.model} ({question})", flush=True)
                return None
            started = time.time()
            entry = {"kind": question, "stage": stage, "tier": TIERS[config.model], "features": Path(path).stem,
                     "useZ": pool.meta["useZ"], "subset": pool.meta["subset"], "trainingData": pool.meta["trainingData"],
                     "fold": fold, **asdict(config)}
            try:
                val = pool.select(val_index)
                model, metrics, logits = fit(pool.select(fitted), val, config, wide.get(path))
                key = (path, config.model, config.motion)
                if key not in costs:
                    costs[key] = deployment_cost(model, stage, pool.x.shape[2])
            except (RuntimeError, FloatingPointError) as error:  # out of memory, bad export, loss not finite
                log_experiment({**entry, "kind": "failed", "question": question, "error": str(error)[:300]}, args.log)
                print(f"FAILED {config.model}: {str(error)[:300]}", flush=True)
                return None
            cost = costs[key]
            fits = cost["int8Bytes"] <= MAX_BYTES[stage]
            result = result or Result(path, config, cost["parameters"], fits)
            right = logits.argmax(axis=1) == val.y
            result.per_signer.update({str(s): float(right[val.signer == s].mean()) for s in np.unique(val.signer)})
            result.folds.append(metrics)
            result.logits.append(logits)
            result.truth.append(val.y)
            log_experiment({**entry, **metrics, **cost, "fitsLimits": fits}, args.log)
            slowest = max(slowest, time.time() - started)
            print(f"{question}: {Path(path).stem} {config.model} motion={config.motion} aug={config.augmentation} "
                  f"pretrain={config.pretrain_epochs} fold={fold} top1={metrics['top1']:.3f} macroF1={metrics['macroF1']:.3f} "
                  f"gap={metrics['lossGap']:.2f} {cost['int8Bytes'] / 1000:.0f} kB {cost['cpuMs']:.2f} ms "
                  f"{metrics['stepMs']:.0f} ms/step", flush=True)
        results[path, config] = result
        return result

    def best(options) -> Result:
        done = [r for r in options if r is not None and r.fits]
        if not done:
            raise SystemExit("No model finished within the time and size limits")
        return promote(done)

    base = TrainConfig(START[stage], epochs=args.epochs, batch_size=1024 if stage == "letters" else 256,
                       learning_rate=2e-3 if stage == "letters" else 1e-3)
    if stage == "letters":
        for path, pool in pools.items():
            fitted, val = signer_folds(pool, args.folds)[0]
            log_experiment({"kind": "baseline", "stage": stage, "features": Path(path).stem, "model": "random-forest",
                            "trainingData": pool.meta["trainingData"], **forest_baseline(pool.select(fitted), pool.select(val))}, args.log)

    leader = best([run("features", path, base) for path in pools])
    for path in [p for p in pools if p != leader.path]:
        del pools[path], full[path]  # several GB, and the 250-sign data comes next
    if stage == "words":
        leader = best([leader, *(run("motion", leader.path, replace(leader.config, motion=m)) for m in (0, 2))])

    names = [n for n in (LETTER_MODELS if stage == "letters" else WORD_MODELS) if stage == "letters" or TIERS[n] < 3]
    compared = [r for r in (run("model", leader.path, replace(leader.config, model=n)) for n in names) if r]
    leader = best([leader, *compared])

    recipes = [replace(leader.config, augmentation=0.5), replace(leader.config, augmentation=1.5, cutmix=0.5 if stage == "words" else 0.0)]
    leader = best([leader, *(run("recipe", leader.path, r) for r in recipes)])

    if args.signs_dir and time.time() < deadline:
        path = leader.path
        meta, file = pools[path].meta, path.with_name(f"all-{path.name}")
        data_prep.main(["words", "--kaggle-dir", args.signs_dir, "--all-signs", "--subset", meta["subset"], "--out", str(file),
                        "--use-z" if meta["useZ"] else "--no-use-z", *(["--cache", str(args.cache)] if args.cache else []),
                        *(["--smoke-test"] if meta["trainingData"] == SYNTHETIC else [])])
        everyone = load_dataset(file)
        file.unlink()
        if set(everyone.signer) != set(full[path].signer) or not set(full[path].labels) <= set(everyone.labels):
            raise SystemExit("The 250-sign data does not hold the same signers and signs")
        wide[path] = everyone.select(split_signers(everyone)[0])
        del everyone
        strongest = sorted(compared, key=lambda r: -r.top1)[0].config.model
        for name in dict.fromkeys([leader.config.model, strongest, "conformer-5"]):
            run("pretrained", path, replace(leader.config, model=name, pretrain_epochs=args.pretrain_epochs,
                                            epochs=max(1, args.epochs // 2)))

    winner = best(r for r in results.values() if r and r.path == leader.path)
    path, config = winner.path, winner.config
    epochs = round(float(np.mean([f["bestEpoch"] for f in winner.folds]))) + 1
    print(f"Winner: {path.stem} {config}. Training it on all {len(np.unique(pools[path].signer))} training signers for {epochs} epochs", flush=True)
    model, _, _ = fit(pools[path], None, config, wide.get(path), stop_epoch=epochs)

    folder = args.out or RUNS_DIR / stage
    save_run(folder, model, config, full[path], path, (np.concatenate(winner.logits), np.concatenate(winner.truth)))
    ranking = [{"features": r.path.stem, "model": r.config.model, "tier": TIERS[r.config.model], "motion": r.config.motion,
                "augmentation": r.config.augmentation, "pretrained": r.config.pretrain_epochs > 0, "parameters": r.parameters,
                "top1": round(r.top1, 4), "top1Worst": round(min(r.per_signer.values()), 4),
                "macroF1": round(float(np.mean([f["macroF1"] for f in r.folds])), 4),
                "lossGap": round(float(np.mean([f["lossGap"] for f in r.folds])), 3)}
               for r in sorted(results.values(), key=lambda r: -r.top1)]
    summary = {"model": config.model, "features": path.stem, "config": asdict(config), "finalEpochs": epochs,
               "unseenSigners": len(winner.per_signer), "meanTop1": winner.top1, "trials": sum(len(r.folds) for r in results.values()),
               "ranking": ranking}
    (folder / "search.json").write_text(json.dumps(summary, indent=2) + "\n")
    print(json.dumps(summary, indent=2))


if __name__ == "__main__":
    main()
