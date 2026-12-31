"""Train one model.

    python3 ml/train.py words --model conv-bigru --data ml/data/words.npz

search.py uses train_model() to compare candidates. Runs on a GPU if there is one.
"""
from __future__ import annotations

import argparse
import copy
import json
import time
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from augment import AugmentConfig, augment, sample_frames
from common import DATA_DIR, EXPERIMENTS, RUNS_DIR, SYNTHETIC, Dataset, load_dataset, log_experiment, score, signer_folds, split_signers
from data_prep import load_prompts
from models import LETTER_MODELS, WORD_MODELS, build_model
from normalize import CONFIG


@dataclass
class TrainConfig:
    model: str
    epochs: int = 60
    patience: int = 10
    batch_size: int = 256
    learning_rate: float = 2e-3
    weight_decay: float = 0.05
    dropout: float = 0.2
    augmentation: float = 1.0
    label_smoothing: float = 0.05
    seed: int = 0


def device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def frames_for(stage: str) -> int:
    return CONFIG["stageA" if stage == "letters" else "stageB"]["frames"]


def mirror_mask(data: Dataset) -> np.ndarray | None:
    """Labels that may be flipped. Letters are already converted to a right hand."""
    if data.meta["stage"] == "letters" or data.meta["subset"] != "holistic83":
        return None
    safe = {p["gloss"] for p in load_prompts(data.meta["language"]) if p["mirrorSafe"]}
    return np.array([label in safe for label in data.labels])


def predict(model, data: Dataset, batch_size: int = 512) -> tuple[np.ndarray, np.ndarray]:
    """Logits and embeddings, preprocessed exactly as in the browser."""
    model.eval()
    where = next(model.parameters()).device
    frames = frames_for(data.meta["stage"])
    logits, embeddings = [], []
    with torch.no_grad():
        for start in range(0, len(data), batch_size):
            part = slice(start, start + batch_size)
            x = torch.as_tensor(data.x[part], dtype=torch.float32, device=where)
            x = sample_frames(x, torch.as_tensor(data.length[part], device=where), frames, None)
            out = model(x, torch.ones(x.shape[:2], device=where))
            logits.append(out[0].float().cpu().numpy())
            embeddings.append(out[1].float().cpu().numpy())
    return np.concatenate(logits), np.concatenate(embeddings)


def train_model(train: Dataset, val: Dataset, config: TrainConfig, model=None, param_groups=None, deadline=None):
    """Early stopping on validation macro-F1. Returns (best model, metrics)."""
    torch.manual_seed(config.seed)
    where = device()
    stage, subset = train.meta["stage"], train.meta["subset"]
    if model is None:
        model = build_model(config.model, len(train.labels), train.meta["useZ"], train.x.shape[2], frames_for(stage), config.dropout)
    model = model.to(where)
    x = torch.as_tensor(train.x, device=where)
    y = torch.as_tensor(train.y, device=where)
    length = torch.as_tensor(train.length, device=where)
    safe = mirror_mask(train)
    safe = None if safe is None or not safe.any() else torch.as_tensor(safe, device=where)

    counts = np.bincount(train.y, minlength=len(train.labels)).clip(min=1)
    weights = torch.as_tensor((counts.mean() / counts) ** 0.5, dtype=torch.float32, device=where)
    batch = min(config.batch_size, len(train))
    steps = len(train) // batch
    groups = param_groups(model, config.learning_rate) if param_groups else model.parameters()
    optimizer = torch.optim.AdamW(groups, lr=config.learning_rate, weight_decay=config.weight_decay)
    peak = [g["lr"] for g in optimizer.param_groups]
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, peak, total_steps=max(2, config.epochs * steps))
    augmentation = AugmentConfig(strength=config.augmentation)
    amp = where.type == "cuda"
    scaler = torch.cuda.amp.GradScaler(enabled=amp)

    best, best_state, best_epoch, started = None, None, -1, time.time()
    for epoch in range(config.epochs):
        model.train()
        order = torch.randperm(len(train), device=where)
        for step in range(steps):
            index = order[step * batch:(step + 1) * batch]
            clip = sample_frames(x[index].float(), length[index], frames_for(stage), augmentation)
            clip = augment(clip, augmentation, subset, None if safe is None else safe[y[index]])
            with torch.autocast(where.type, enabled=amp):
                logits, _ = model(clip, torch.ones(clip.shape[:2], device=where))
                loss = F.cross_entropy(logits.float(), y[index], weight=weights, label_smoothing=config.label_smoothing)
            if not torch.isfinite(loss):
                raise FloatingPointError(f"loss is {loss.item()} at epoch {epoch}")
            optimizer.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            schedule.step()
        metrics = score(predict(model, val)[0], val.y, val.labels)
        if best is None or metrics["macroF1"] > best["macroF1"]:
            best, best_state, best_epoch = metrics, copy.deepcopy(model.state_dict()), epoch
        if epoch - best_epoch >= config.patience or (deadline and time.time() > deadline):
            break
    model.load_state_dict(best_state)
    return model, {**best, "bestEpoch": best_epoch, "trainSeconds": round(time.time() - started, 1)}


def save_run(folder: Path, model, config: TrainConfig, data: Dataset, data_path, val_signers) -> None:
    folder.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state": {k: v.cpu() for k, v in model.state_dict().items()},
        "config": asdict(config), "labels": data.labels, "meta": data.meta,
        "keypoints": data.x.shape[2], "data": str(data_path), "valSigners": [str(s) for s in val_signers],
    }, folder / "best.pt")


def load_run(folder: Path):
    run = torch.load(folder / "best.pt", map_location="cpu")
    config, meta = run["config"], run["meta"]
    model = build_model(config["model"], len(run["labels"]), meta["useZ"], run["keypoints"], frames_for(meta["stage"]), config["dropout"])
    model.load_state_dict(run["state"])
    return model.eval(), run


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--model", required=True, choices=[*LETTER_MODELS, *WORD_MODELS])
    parser.add_argument("--data", type=Path)
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--augmentation", type=float, default=1.0)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if (args.model in LETTER_MODELS) != (args.stage == "letters"):
        parser.error(f"{args.model} is not a {args.stage} model")
    path = args.data or DATA_DIR / f"{args.stage}.npz"
    data = load_dataset(path)
    pool = data.select(split_signers(data)[0])
    fit, val = signer_folds(pool, 5)[0]
    config = TrainConfig(args.model, epochs=args.epochs, augmentation=args.augmentation, seed=args.seed)
    model, metrics = train_model(pool.select(fit), pool.select(val), config)
    save_run(args.out or RUNS_DIR / args.stage, model, config, data, path, np.unique(pool.signer[val]))
    if data.meta["trainingData"] != SYNTHETIC:
        log_experiment({"kind": "train", "stage": args.stage, **asdict(config), **metrics}, EXPERIMENTS)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
