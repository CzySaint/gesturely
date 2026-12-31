"""Adapt the ASL sign encoder to Kenyan Sign Language recordings.

    python3 ml/data_prep.py words --language ksl --takes ksl-export.json --out ml/data/ksl.npz
    python3 ml/finetune_ksl.py --data ml/data/ksl.npz
    python3 ml/evaluate.py words --run ml/runs/ksl-words

Keeps the encoder, replaces the vocabulary head, and trains both, the encoder more slowly.
The data must come from fluent KSL signers who consented, with the dialect recorded. The
Maseno KSL pose dataset has 33 body points and no hands, so it does not fit this encoder.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np

from common import EXPERIMENTS, REAL, RUNS_DIR, load_dataset, log_experiment, signer_folds, split_signers
from models import build_model
from train import TrainConfig, frames_for, load_run, save_run, train_model

HEAD = "head.weight"


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--from-run", type=Path, default=RUNS_DIR / "words")
    parser.add_argument("--out", type=Path, default=RUNS_DIR / "ksl-words")
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--encoder-rate", type=float, default=0.1, help="encoder learning rate / head learning rate")
    args = parser.parse_args(argv)

    _, run = load_run(args.from_run)
    data = load_dataset(args.data)
    if data.meta["language"] != "ksl":
        parser.error(f"{args.data} holds {data.meta['language']} data")
    for key in ("stage", "subset", "useZ", "normalizerVersion"):
        if data.meta[key] != run["meta"][key]:
            parser.error(f"{key} differs from the encoder's: {data.meta[key]} and {run['meta'][key]}")

    config = TrainConfig(run["config"]["model"], epochs=args.epochs, learning_rate=1e-3, dropout=run["config"]["dropout"])
    model = build_model(config.model, len(data.labels), data.meta["useZ"], data.x.shape[2], frames_for("words"), config.dropout)
    encoder = {k: v for k, v in run["state"].items() if k != HEAD}
    missing, unexpected = model.load_state_dict(encoder, strict=False)
    assert missing == [HEAD] and not unexpected

    def groups(net, rate):
        return [
            {"params": [p for n, p in net.named_parameters() if n == HEAD], "lr": rate},
            {"params": [p for n, p in net.named_parameters() if n != HEAD], "lr": rate * args.encoder_rate},
        ]

    pool = data.select(split_signers(data)[0])
    fit, val = signer_folds(pool, 3)[0]
    model, metrics = train_model(pool.select(fit), pool.select(val), config, model=model, param_groups=groups)
    save_run(args.out, model, config, data, args.data, np.unique(pool.signer[val]))
    if data.meta["trainingData"] == REAL:
        log_experiment({"kind": "finetune-ksl", "from": str(args.from_run), "model": config.model, **metrics}, EXPERIMENTS)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
