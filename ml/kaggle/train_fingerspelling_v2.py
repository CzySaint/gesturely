"""Fingerspelling v2: read whole spelled phrases, then single signs of letters.

    python3 ml/kaggle/train_fingerspelling_v2.py check  --kaggle-dir <asl-fingerspelling>
    python3 ml/kaggle/train_fingerspelling_v2.py ctc    --kaggle-dir <asl-fingerspelling> --out ml/runs/fingerspelling-v2
    python3 ml/kaggle/train_fingerspelling_v2.py letters --exports approved_export.jsonl --encoder ml/runs/fingerspelling-v2/ctc.pt

Version 1 cut phrases into single frames with machine-made labels. This version never does.

ctc      One encoder learns from whole phrases (CTC loss), on both the main and the supplemental
         Kaggle files. It is tested once, on signers kept out of everything.
letters  The same encoder, with a small head, learns A to Z and "not a letter" from short clips
         that people recorded on /contribute and a reviewer approved. Moving letters such as J and Z
         are included, because it sees the whole clip.

Nothing here writes to config/metrics.json or public/models. The app has no streaming reader yet.
See ml/kaggle/FINGERSPELLING_V2.md.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np
import torch
from torch import nn

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from align_letters import edit_distance
from augment import AugmentConfig, augment
from common import NO_SIGN, score, test_signers
from data_prep import KAGGLE_TYPES, LEGACY, estimate_aspect, read_takes, shorten
from models import AttentionBlock, ConvBlock, SequenceStem
from normalize import CONFIG, LANDMARKS, normalize_subset

SUBSET = "holistic118"
POINTS = CONFIG["stageB"]["subsets"][SUBSET]["legacy543_to_subset"]
LAYOUT = {s["name"]: slice(s["start"], s["start"] + s["count"]) for s in CONFIG["stageB"]["subsets"][SUBSET]["segments"]}
# Both files of the competition, as counted from the files themselves on 2 January 2027
SOURCES = {"train": ("train.csv", 67208, 94), "supplemental": ("supplemental_metadata.csv", 52958, 72)}
BLANK = 0
LETTERS = [*"ABCDEFGHIJKLMNOPQRSTUVWXYZ", NO_SIGN]
STRIDE = 2


@dataclass
class V2Config:
    width: int = 192
    layers: int = 4
    heads: int = 4
    kernel: int = 15
    dropout: float = 0.1
    drop_path: float = 0.1
    max_frames: int = 384
    epochs: int = 40
    batch: int = 64
    learning_rate: float = 1e-3
    cut_mix: float = 0.25
    time_stretch: float = 0.3
    seed: int = 0


# --- Data ---------------------------------------------------------------------------------

def kaggle_columns() -> list[str]:
    """The 354 columns of the 118 points, in subset order. Order: point, then x, y, z."""
    names = {}
    for kind, group in KAGGLE_TYPES.items():
        size = {"face": 468, "pose": 33}.get(kind, LANDMARKS)
        names.update({LEGACY[group] + i: f"{kind}_{i}" for i in range(size)})
    return [f"{axis}_{names[i]}" for i in POINTS for axis in "xyz"]


def phrase_table(root: Path, sources):
    import pandas as pd

    tables = []
    for source in sources:
        table = pd.read_csv(root / SOURCES[source][0], dtype={"phrase": str}, keep_default_na=False)
        tables.append(table.assign(source=source))
    table = pd.concat(tables, ignore_index=True)
    table["signer"] = "kaggle-" + table["participant_id"].astype(str)
    table["phrase"] = table["phrase"].str.lower()
    return table


def check(root: Path) -> dict:
    """Stops if the files are not what this script expects. Reads only the tables and one file's header."""
    import pyarrow.parquet as pq

    table = phrase_table(root, SOURCES)
    found = {}
    for source, (_, sequences, people) in SOURCES.items():
        part = table[table["source"] == source]
        found[source] = {"sequences": len(part), "signers": int(part["participant_id"].nunique()),
                         "differentPhrases": int(part["phrase"].nunique())}
        if (len(part), part["participant_id"].nunique()) != (sequences, people):
            raise SystemExit(f"{source}: expected {sequences} sequences by {people} people, found {found[source]}")
        file = root / part["path"].iloc[0]
        if file.exists():
            missing = set(kaggle_columns()) - set(pq.read_schema(file).names)
            if missing:
                raise SystemExit(f"{file} lacks columns such as {sorted(missing)[0]}")
    people = {s: set(table[table["source"] == s]["participant_id"]) for s in SOURCES}
    found["signersInBoth"] = len(people["train"] & people["supplemental"])
    found["testSigners"] = len(test_signers(table["signer"]))
    return found


def sequences(root: Path, table, columns):
    """(row, raw points) for each phrase. Frames without a hand are left out, as the app does."""
    import pandas as pd

    for path, group in table.groupby("path", sort=True):
        frames = pd.read_parquet(root / path, columns=columns)
        by_sequence = {key: part.to_numpy(np.float32) for key, part in frames.groupby(level=0)}
        for row in group.itertuples():
            if row.sequence_id in by_sequence:
                raw = by_sequence[row.sequence_id].reshape(-1, len(columns) // 3, 3)
                hands = np.isfinite(raw[:, : 2 * LANDMARKS, :2]).all(axis=2).reshape(-1, 2, LANDMARKS).all(axis=2)
                yield row, raw[hands.any(axis=1)]


def read_phrases(root: Path, table, max_frames: int) -> list[dict]:
    """Every phrase, normalized. Reads the files twice, because all raw points would not fit in memory."""
    columns, hands = kaggle_columns(), {}
    # The files do not say how wide each picture was, so it is estimated per signer and source.
    for row, raw in sequences(root, table, columns[: 2 * LANDMARKS * 3]):
        own = hands.setdefault((row.signer, row.source), [])
        if len(own) < 200:
            whole = raw.reshape(-1, LANDMARKS, 3)
            own.append(whole[np.isfinite(whole[..., :2]).all(axis=(1, 2))][::2][:100])
    aspects = {key: estimate_aspect(np.concatenate(own)) for key, own in hands.items() if sum(map(len, own))}
    channels = 3 if CONFIG["useZ"] else 2
    clips = []
    for row, raw in sequences(root, table, columns):
        if len(raw) and (row.signer, row.source) in aspects:
            x = shorten(normalize_subset(raw, SUBSET, aspects[row.signer, row.source], 1.0), max_frames)
            clips.append({"x": x[..., :channels], "phrase": row.phrase, "signer": row.signer})
            if len(clips) % 10000 == 0:
                print(f"{len(clips)} phrases read", flush=True)
    return clips


def steps_needed(target) -> int:
    """CTC needs one step per symbol, and one more between two equal ones."""
    return len(target) + sum(a == b for a, b in zip(target, target[1:]))


def output_steps(frames: int) -> int:
    return (frames + STRIDE - 1) // STRIDE


def usable(clips: list[dict]) -> list[dict]:
    return [c for c in clips if c["phrase"] and output_steps(len(c["x"])) >= steps_needed(c["phrase"])]


# --- Augmentation for phrases ---------------------------------------------------------------

def stretch(x: np.ndarray, amount: float, limit: int, rng) -> np.ndarray:
    """The same phrase signed faster or slower, by repeating or leaving out frames."""
    length = int(np.clip(round(len(x) * (1 + rng.uniform(-amount, amount))), 1, limit))
    return x[np.floor(np.linspace(0, len(x) - 1, length) + 0.5).astype(int)]


def cut_phrases(a: tuple, b: tuple, limit: int, rng) -> tuple[np.ndarray, str]:
    """CutMix for phrases: the start of one clip, then the end of another.

    Nobody labelled where each letter is, so the text is cut at the same share as the frames.
    The letter next to the cut can be wrong, which is why only some clips are mixed.
    """
    (xa, ta), (xb, tb) = a, b
    share = rng.uniform(0.25, 0.75)
    first, last = int(len(xa) * share), int(len(xb) * share)
    text = ta[: round(len(ta) * share)] + tb[round(len(tb) * share):]
    x = np.concatenate([xa[:first], xb[last:]])[:limit]
    return (x, text) if text and output_steps(len(x)) >= steps_needed(text) else a


def phrase_batch(part, clips, code, config: V2Config, rng=None):
    rows = []
    for i in part:
        row = (clips[i]["x"], clips[i]["phrase"])
        if rng is not None:
            if rng.random() < config.cut_mix:
                other = clips[rng.integers(len(clips))]
                row = cut_phrases(row, (other["x"], other["phrase"]), config.max_frames, rng)
            faster = stretch(row[0], config.time_stretch, config.max_frames, rng)
            if output_steps(len(faster)) >= steps_needed(row[1]):
                row = (faster, row[1])
        rows.append(row)
    longest = max(len(x) for x, _ in rows)
    x = np.zeros((len(rows), longest, len(POINTS), 3), np.float32)
    for i, (frames, _) in enumerate(rows):
        x[i, : len(frames), :, : frames.shape[2]] = frames
    lengths = torch.tensor([len(f) for f, _ in rows])
    return torch.from_numpy(x), lengths, [[code[c] for c in text] for _, text in rows]


def drop_parts(x, mask, config: AugmentConfig):
    """Finger, face and body dropout plus small rotations, shared with the sign model."""
    return augment(x, config, SUBSET) * mask[..., None, None]


# --- Model ----------------------------------------------------------------------------------

def positions(frames: int, width: int, device) -> torch.Tensor:
    """Sine positions, so a phrase may be any length."""
    step = torch.arange(frames, device=device).float()[:, None]
    rate = torch.exp(torch.arange(0, width, 2, device=device).float() * (-math.log(10000.0) / width))
    out = torch.zeros(frames, width, device=device)
    out[:, 0::2], out[:, 1::2] = torch.sin(step * rate), torch.cos(step * rate)
    return out


class Encoder(nn.Module):
    """Conv1D stem, half the frame rate, then attention and convolution in turn (Squeezeformer-lite)."""

    def __init__(self, config: V2Config):
        super().__init__()
        self.stem = SequenceStem(len(POINTS), CONFIG["useZ"], config.width, convs=2, motion=1)
        self.shrink = nn.Conv1d(config.width, config.width, 3, stride=STRIDE, padding=1)
        rates = [config.drop_path * (i + 1) / config.layers for i in range(config.layers)]
        self.attention = nn.ModuleList(
            AttentionBlock(config.width, config.heads, config.width * 4, config.dropout, rate) for rate in rates)
        self.mixers = nn.ModuleList(ConvBlock(config.width, config.kernel, config.dropout, rate) for rate in rates)
        self.norm = nn.LayerNorm(config.width)

    def forward(self, x, mask):
        h = self.stem(x, mask)
        h = self.shrink(h.transpose(1, 2)).transpose(1, 2)
        mask = mask[:, ::STRIDE]
        h = (h + positions(h.shape[1], h.shape[2], h.device)) * mask.unsqueeze(-1)
        for attend, mix in zip(self.attention, self.mixers):
            h = mix(attend(h, mask), mask)
        return self.norm(h), mask


class PhraseReader(nn.Module):
    def __init__(self, symbols: int, config: V2Config):
        super().__init__()
        self.encoder = Encoder(config)
        self.out = nn.Linear(config.width, symbols + 1)

    def forward(self, x, mask):
        h, mask = self.encoder(x, mask)
        return self.out(h).log_softmax(-1), mask


class LetterReader(nn.Module):
    """One answer per clip: A to Z, or not a letter."""

    def __init__(self, config: V2Config, classes: int = len(LETTERS)):
        super().__init__()
        self.encoder = Encoder(config)
        self.drop = nn.Dropout(0.3)
        self.out = nn.Linear(config.width * 2, classes)

    def forward(self, x, mask):
        h, mask = self.encoder(x, mask)
        weight = mask.unsqueeze(-1)
        mean = (h * weight).sum(1) / weight.sum(1).clamp(min=1)
        peak = (h - (1 - weight) * 1e4).amax(1)
        return self.out(self.drop(torch.cat([mean, peak], -1)))


def frame_mask(lengths, longest: int, device):
    return (torch.arange(longest, device=device)[None] < lengths.to(device)[:, None]).float()


# --- Training -------------------------------------------------------------------------------

def device() -> torch.device:
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def split_people(signers):
    """Three groups that share nobody: to learn from, to choose the best epoch with, to test once."""
    people = sorted(set(signers))
    if len(people) < 4:
        raise SystemExit(f"Need clips from at least 4 people, got {len(people)}")
    test = set(test_signers(people))
    rest = [p for p in people if p not in test]
    tune = set(test_signers(rest))
    return set(rest) - tune, tune, test


def greedy(log_probs: np.ndarray, alphabet: list[str]) -> str:
    best = log_probs.argmax(axis=1)
    return "".join(alphabet[s - 1] for s, p in zip(best, np.concatenate([[BLANK], best])) if s != BLANK and s != p)


def error_rate(model, clips, alphabet, code, config: V2Config) -> dict:
    """Character error rate: wrong, missing and extra characters as a share of the real ones."""
    model.eval()
    where = next(model.parameters()).device
    errors = total = 0
    by_signer: dict[str, list[int]] = {}
    with torch.no_grad():
        for start in range(0, len(clips), config.batch):
            part = range(start, min(len(clips), start + config.batch))
            x, lengths, _ = phrase_batch(part, clips, code, config)
            out, mask = model(x.to(where), frame_mask(lengths, x.shape[1], where))
            for i, log_probs, steps in zip(part, out.float().cpu().numpy(), mask.sum(1).int().tolist()):
                wrong = edit_distance(greedy(log_probs[:steps], alphabet), clips[i]["phrase"])
                own = by_signer.setdefault(clips[i]["signer"], [0, 0])
                own[0] += wrong
                own[1] += len(clips[i]["phrase"])
                errors, total = errors + wrong, total + len(clips[i]["phrase"])
    rates = [e / max(t, 1) for e, t in by_signer.values()]
    return {"characterErrorRate": errors / max(total, 1), "phrases": len(clips), "signers": len(rates),
            "worstSignerErrorRate": max(rates, default=None)}


def optimizer_for(model, config: V2Config, steps: int):
    optimizer = torch.optim.AdamW(model.parameters(), config.learning_rate, weight_decay=0.05)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, config.learning_rate, total_steps=max(4, steps), pct_start=0.1)
    return optimizer, schedule


def train_ctc(clips: list[dict], config: V2Config, out: Path, smoke_test: bool = False) -> dict:
    clips = usable(clips)
    learn, tune, test = split_people(c["signer"] for c in clips)
    groups = {name: [c for c in clips if c["signer"] in people] for name, people in
              (("learn", learn), ("tune", tune), ("test", test))}
    # Test phrases may hold characters nobody else signed. They then count as errors.
    alphabet = sorted({ch for c in clips for ch in c["phrase"]})
    code = {ch: i + 1 for i, ch in enumerate(alphabet)}
    torch.manual_seed(config.seed)
    rng, where = np.random.default_rng(config.seed), device()
    model = PhraseReader(len(alphabet), config).to(where)
    steps = -(-len(groups["learn"]) // config.batch)
    optimizer, schedule = optimizer_for(model, config, config.epochs * steps)
    loss_fn, parts = nn.CTCLoss(blank=BLANK, zero_infinity=True), AugmentConfig()
    amp = where.type == "cuda"
    scaler = torch.cuda.amp.GradScaler(enabled=amp)
    best, best_state = math.inf, None
    for epoch in range(config.epochs):
        model.train()
        losses, order = [], rng.permutation(len(groups["learn"]))
        for start in range(0, len(order), config.batch):
            x, lengths, targets = phrase_batch(order[start:start + config.batch], groups["learn"], code, config, rng)
            x, mask = x.to(where), frame_mask(lengths, x.shape[1], where)
            with torch.autocast(where.type, enabled=amp):
                log_probs, steps_mask = model(drop_parts(x, mask, parts), mask)
            loss = loss_fn(log_probs.float().transpose(0, 1), torch.tensor([s for t in targets for s in t], device=where),
                           steps_mask.sum(1).long(), torch.tensor([len(t) for t in targets], device=where))
            optimizer.zero_grad()
            scaler.scale(loss).backward()
            scaler.unscale_(optimizer)
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            scaler.step(optimizer)
            scaler.update()
            schedule.step()
            losses.append(loss.item())
        rate = error_rate(model, groups["tune"], alphabet, code, config)["characterErrorRate"]
        print(f"epoch {epoch}: loss {np.mean(losses):.3f}, tuning signers' character error rate {rate:.3f}", flush=True)
        if rate < best:
            best, best_state = rate, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    model.load_state_dict(best_state)
    result = {"stage": "fingerspelling-ctc", "config": asdict(config), "tuningErrorRate": best,
              "test": error_rate(model, groups["test"], alphabet, code, config),
              "people": {k: len(v) for k, v in (("learn", learn), ("tune", tune), ("test", test))},
              "normalizerVersion": CONFIG["normalizerVersion"], "subset": SUBSET}
    result["trainingData"] = "synthetic-smoke-test" if smoke_test else "real"
    out.mkdir(parents=True, exist_ok=True)
    torch.save({"state": best_state, "alphabet": alphabet, "config": asdict(config), "testSigners": sorted(test)}, out / "ctc.pt")
    (out / "ctc.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


def read_letters(exports, config: V2Config, smoke_test: bool) -> list[dict]:
    """Approved clips of single letters and of ordinary movement. Only ASL: KSL gets its own model."""
    args = argparse.Namespace(takes=exports, language="asl", use_z=None, subset=SUBSET, smoke_test=smoke_test)
    clips = []
    for take, frames in read_takes(args, tracker="words"):
        if take["label"] not in LETTERS:
            continue
        seen = [f["holistic"].reshape(-1, 3) for f in frames if f["holistic"] is not None and any(f["slotPresent"])]
        if len(seen) >= 6:
            clips.append({"x": shorten(np.stack(seen), config.max_frames), "label": LETTERS.index(take["label"]),
                          "signer": take["metadata"]["signerId"]})
    return clips


def train_letters(clips: list[dict], config: V2Config, out: Path, encoder: Path | None, smoke_test: bool = False) -> dict:
    learn, tune, test = split_people(c["signer"] for c in clips)
    torch.manual_seed(config.seed)
    rng, where = np.random.default_rng(config.seed), device()
    saved = torch.load(encoder, map_location="cpu", weights_only=True) if encoder else None
    if saved:
        config = V2Config(**{**asdict(config), **{k: saved["config"][k] for k in ("width", "layers", "heads", "kernel")}})
    model = LetterReader(config).to(where)
    if saved:
        model.encoder.load_state_dict({k[8:]: v for k, v in saved["state"].items() if k.startswith("encoder.")})
    rows = {name: [c for c in clips if c["signer"] in group] for name, group in (("learn", learn), ("tune", tune), ("test", test))}
    # Rare letters count as much as common ones.
    counts = np.bincount([c["label"] for c in rows["learn"]], minlength=len(LETTERS))
    weight = torch.tensor(np.where(counts > 0, counts.sum() / np.maximum(counts, 1) / max((counts > 0).sum(), 1), 0), dtype=torch.float32)
    loss_fn = nn.CrossEntropyLoss(weight=weight.to(where), label_smoothing=0.05)

    def batch(part, source, train: bool):
        frames = [stretch(source[i]["x"], config.time_stretch, config.max_frames, rng) if train else source[i]["x"] for i in part]
        x = np.zeros((len(frames), max(map(len, frames)), len(POINTS), 3), np.float32)
        for i, f in enumerate(frames):
            x[i, : len(f)] = f
        mask = frame_mask(torch.tensor([len(f) for f in frames]), x.shape[1], where)
        x = torch.from_numpy(x).to(where)
        return (drop_parts(x, mask, AugmentConfig()) if train else x), mask, torch.tensor([source[i]["label"] for i in part], device=where)

    def evaluate(source):
        model.eval()
        with torch.no_grad():
            logits = np.concatenate([model(*batch(range(s, min(len(source), s + config.batch)), source, False)[:2]).float().cpu().numpy()
                                     for s in range(0, len(source), config.batch)])
        return score(logits, np.array([c["label"] for c in source]), LETTERS)

    optimizer, schedule = optimizer_for(model, config, config.epochs * -(-len(rows["learn"]) // config.batch))
    best, best_state = -1.0, None
    for epoch in range(config.epochs):
        model.train()
        order = rng.permutation(len(rows["learn"]))
        for start in range(0, len(order), config.batch):
            x, mask, y = batch(order[start:start + config.batch], rows["learn"], True)
            loss = loss_fn(model(x, mask), y)
            optimizer.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
        f1 = evaluate(rows["tune"])["macroF1"]
        print(f"epoch {epoch}: tuning signers' macro-F1 {f1:.3f}", flush=True)
        if f1 > best:
            best, best_state = f1, {k: v.detach().cpu().clone() for k, v in model.state_dict().items()}
    model.load_state_dict(best_state)
    result = {"stage": "isolated-letters", "classes": LETTERS, "test": evaluate(rows["test"]), "tuningMacroF1": best,
              "people": {"learn": len(learn), "tune": len(tune), "test": len(test)}, "pretrained": bool(encoder),
              "lettersWithoutClips": [LETTERS[i] for i in np.flatnonzero(counts == 0)],
              "normalizerVersion": CONFIG["normalizerVersion"], "subset": SUBSET}
    result["trainingData"] = "synthetic-smoke-test" if smoke_test else "real"
    out.mkdir(parents=True, exist_ok=True)
    torch.save({"state": best_state, "labels": LETTERS, "config": asdict(config)}, out / "letters.pt")
    (out / "letters.json").write_text(json.dumps(result, indent=2) + "\n")
    return result


def main(argv=None) -> None:
    root = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    commands = root.add_subparsers(dest="command", required=True)
    for name in ("check", "ctc", "letters"):
        p = commands.add_parser(name)
        if name != "letters":
            p.add_argument("--kaggle-dir", type=Path, required=True)
        if name == "check":
            continue
        p.add_argument("--out", type=Path, default=Path("ml/runs/fingerspelling-v2"))
        p.add_argument("--epochs", type=int, default=V2Config.epochs)
        p.add_argument("--batch", type=int, default=V2Config.batch)
        p.add_argument("--smoke-test", action="store_true", help="accept test files; the scores mean nothing")
        if name == "ctc":
            p.add_argument("--sources", nargs="+", choices=list(SOURCES), default=list(SOURCES))
            p.add_argument("--limit", type=int, help="phrases to use, for a cheap first run")
        else:
            p.add_argument("--exports", nargs="+", required=True, help="approved_export.jsonl from /review")
            p.add_argument("--encoder", type=Path, help="ctc.pt, to start from what phrases taught it")
    args = root.parse_args(argv)
    if args.command == "check":
        return print(json.dumps(check(args.kaggle_dir), indent=2))
    config = V2Config(epochs=args.epochs, batch=args.batch)
    if args.command == "ctc":
        if not args.smoke_test:
            print(json.dumps(check(args.kaggle_dir), indent=2))
        table = phrase_table(args.kaggle_dir, args.sources)
        if args.limit and args.limit < len(table):
            table = table.sample(args.limit, random_state=config.seed)
        result = train_ctc(read_phrases(args.kaggle_dir, table, config.max_frames), config, args.out, args.smoke_test)
    else:
        result = train_letters(read_letters(args.exports, config, args.smoke_test), config, args.out, args.encoder, args.smoke_test)
    print(json.dumps({**result, "config": None, "test": {k: v for k, v in result["test"].items() if k != "confusedPairs"}}, indent=2))


if __name__ == "__main__":
    main()
