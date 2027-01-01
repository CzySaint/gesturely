"""Train one model.

    python3 ml/train.py words --model conv-bigru --data ml/data/words.npz

search.py uses fit() to compare candidates. Runs on a GPU if there is one.
"""
from __future__ import annotations

import argparse
import copy
import json
import time
from dataclasses import asdict, dataclass, replace
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

from augment import AugmentConfig, augment, cut_mix, sample_frames
from common import DATA_DIR, EXPERIMENTS, RUNS_DIR, SYNTHETIC, Dataset, load_dataset, log_experiment, score, signer_folds, split_signers
from data_prep import load_prompts
from models import LETTER_MODELS, WORD_MODELS, build_model
from normalize import CONFIG


@dataclass(frozen=True)
class TrainConfig:
    model: str
    epochs: int = 60
    patience: int = 12
    batch_size: int = 256
    learning_rate: float = 1e-3
    weight_decay: float = 0.05
    dropout: float = 0.2
    augmentation: float = 1.0
    cutmix: float = 0.0  # share of batches in which clips swap a stretch of time
    label_smoothing: float = 0.05
    motion: int = 1  # 0 positions, 1 + velocity, 2 + acceleration
    pretrain_epochs: int = 0  # first learn all 250 signs for this long
    seed: int = 0


EMA_DECAY = 0.995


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


def build(config: TrainConfig, data: Dataset):
    return build_model(config.model, len(data.labels), data.meta["useZ"], data.x.shape[2],
                       frames_for(data.meta["stage"]), config.dropout, config.motion)


@torch.no_grad()
def update_average(average, model, step: int) -> None:
    """Keep a running average of the weights, which generalizes better than the last step."""
    decay = min(EMA_DECAY, (1 + step) / (10 + step))
    for kept, new in zip(average.state_dict().values(), model.state_dict().values()):
        if kept.dtype.is_floating_point:
            kept.lerp_(new, 1 - decay)
        else:
            kept.copy_(new)


def plain_loss(logits: np.ndarray, y: np.ndarray) -> float:
    return float(F.cross_entropy(torch.as_tensor(logits), torch.as_tensor(y)))


def train_model(train: Dataset, val: Dataset | None, config: TrainConfig, model=None, param_groups=None, stop_epoch=None):
    """Returns (averaged model, metrics, validation logits).

    With `val`, keeps the epoch with the best macro-F1 on it and may stop early, but only in the
    second half, when the learning rate is coming down. Without `val`, trains for `stop_epoch`
    epochs of the same schedule.
    """
    torch.manual_seed(config.seed)
    where = device()
    stage, subset = train.meta["stage"], train.meta["subset"]
    model = (model or build(config, train)).to(where)
    average = copy.deepcopy(model).eval()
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
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, peak, total_steps=max(2, config.epochs * steps), pct_start=0.2)
    augmentation = AugmentConfig(strength=config.augmentation)
    amp = where.type == "cuda"
    scaler = torch.cuda.amp.GradScaler(enabled=amp)
    random = np.random.default_rng(config.seed)

    def loss_of(logits, target):
        return F.cross_entropy(logits.float(), target, weight=weights, label_smoothing=config.label_smoothing)

    best, best_state, best_epoch, started, done = None, None, -1, time.time(), 0
    for epoch in range(config.epochs if stop_epoch is None else min(stop_epoch, config.epochs)):
        model.train()
        order = torch.randperm(len(train), device=where)
        for step in range(steps):
            index = order[step * batch:(step + 1) * batch]
            clip = sample_frames(x[index].float(), length[index], frames_for(stage), augmentation)
            clip = augment(clip, augmentation, subset, None if safe is None else safe[y[index]])
            share = 0.0
            if random.random() < config.cutmix:
                clip, other, share = cut_mix(clip)
            with torch.autocast(where.type, enabled=amp):
                logits, _ = model(clip, torch.ones(clip.shape[:2], device=where))
            loss = loss_of(logits, y[index])
            if share:
                loss = (1 - share) * loss + share * loss_of(logits, y[index][other])
            if not torch.isfinite(loss):
                raise FloatingPointError(f"loss is {loss.item()} at epoch {epoch}")
            optimizer.zero_grad(set_to_none=True)
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            schedule.step()
            update_average(average, model, done)
            done += 1
        if val is None:
            continue
        metrics = score(predict(average, val)[0], val.y, val.labels)
        if best is None or metrics["macroF1"] > best["macroF1"]:
            best, best_state, best_epoch = metrics, copy.deepcopy(average.state_dict()), epoch
        if epoch >= config.epochs // 2 and epoch - best_epoch >= config.patience:
            break
    seconds = time.time() - started
    speed = {"trainSeconds": round(seconds, 1), "stepMs": round(seconds * 1000 / max(done, 1), 1)}
    if val is None:
        return average, speed, None

    average.load_state_dict(best_state)
    logits = predict(average, val)[0]
    some = train.select(np.sort(random.permutation(len(train))[:2000]))
    seen = predict(average, some)[0]
    losses = {"trainLoss": plain_loss(seen, some.y), "valLoss": plain_loss(logits, val.y)}
    return average, {**best, **losses, "lossGap": losses["valLoss"] - losses["trainLoss"],
                     "trainTop1": float((seen.argmax(1) == some.y).mean()), "bestEpoch": best_epoch, **speed}, logits


def keep_labels(model, wide_labels: list[str], labels: list[str]):
    """Shrink a model that learned many signs to the ones we need, keeping what it learned."""
    rows = [wide_labels.index(label) for label in labels]
    model.head.weight = torch.nn.Parameter(model.head.weight.detach()[rows].clone())
    return model


def fit(train: Dataset, val: Dataset | None, config: TrainConfig, wide: Dataset | None = None, stop_epoch=None):
    """train_model(), after learning all 250 signs from the same training signers if asked to."""
    model = None
    if config.pretrain_epochs:
        source = wide.select(np.flatnonzero(np.isin(wide.signer, np.unique(train.signer))))
        if val is not None and set(source.signer) & set(val.signer):
            raise ValueError("a validation signer is in the pretraining data")
        model, _, _ = train_model(source, None, replace(config, epochs=config.pretrain_epochs))
        model = keep_labels(model, wide.labels, train.labels)
        config = replace(config, learning_rate=config.learning_rate * 0.3)
    return train_model(train, val, config, model=model, stop_epoch=stop_epoch)


def save_run(folder: Path, model, config: TrainConfig, data: Dataset, data_path, unseen: tuple) -> None:
    """`unseen` is (logits, true labels) for signers the predicting model had not seen, for calibration."""
    folder.mkdir(parents=True, exist_ok=True)
    torch.save({
        "state": {k: v.cpu() for k, v in model.state_dict().items()},
        "config": asdict(config), "labels": data.labels, "meta": data.meta,
        "keypoints": data.x.shape[2], "data": str(data_path),
    }, folder / "best.pt")
    np.savez(folder / "unseen.npz", logits=unseen[0], y=unseen[1])


def load_run(folder: Path):
    run = torch.load(folder / "best.pt", map_location="cpu")
    config, meta = run["config"], run["meta"]
    model = build_model(config["model"], len(run["labels"]), meta["useZ"], run["keypoints"], frames_for(meta["stage"]),
                        config["dropout"], config["motion"])
    model.load_state_dict(run["state"])
    return model.eval(), run


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--model", required=True, choices=[*LETTER_MODELS, *WORD_MODELS])
    parser.add_argument("--data", type=Path)
    parser.add_argument("--epochs", type=int, default=60)
    parser.add_argument("--augmentation", type=float, default=1.0)
    parser.add_argument("--motion", type=int, choices=[0, 1, 2], default=1)
    parser.add_argument("--seed", type=int, default=0)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args()
    if (args.model in LETTER_MODELS) != (args.stage == "letters"):
        parser.error(f"{args.model} is not a {args.stage} model")
    path = args.data or DATA_DIR / f"{args.stage}.npz"
    data = load_dataset(path)
    pool = data.select(split_signers(data)[0])
    fitted, val = signer_folds(pool, 5)[0]
    config = TrainConfig(args.model, epochs=args.epochs, augmentation=args.augmentation, motion=args.motion, seed=args.seed)
    model, metrics, logits = train_model(pool.select(fitted), pool.select(val), config)
    save_run(args.out or RUNS_DIR / args.stage, model, config, data, path, (logits, pool.y[val]))
    if data.meta["trainingData"] != SYNTHETIC:
        log_experiment({"kind": "train", "stage": args.stage, **asdict(config), **metrics}, EXPERIMENTS)
    print(json.dumps(metrics, indent=2))


if __name__ == "__main__":
    main()
