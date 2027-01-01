"""Find single letters inside the Kaggle fingerspelling phrases.

    python3 ml/align_letters.py --kaggle-dir <asl-fingerspelling> --out ml/data/aligned.npz

The Kaggle "asl-fingerspelling" data (CC BY 4.0) says which phrase was spelled, not when
each letter happened. This trains a small CTC reader on whole phrases, then uses it to line
each known phrase up with its frames. Around each letter it keeps the frame where the hand
moves least, because letters are held and transitions are not.

The labels are therefore machine-made. Accuracy measured on them is partly agreement with
this aligner, so the final check must use /record letters from signers who were not in training.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
import torch
from torch import nn

from common import NO_SIGN, test_signers
from data_prep import estimate_aspect, pack
from normalize import CHANNELS, LANDMARKS, mirror_hand, normalize_hand

# Frames either side of the reader's own frames in which to look for the hold
HOLD_WINDOW = 4
LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
BLANK = 0


def choose_phrases(table, limit: int):
    """Phrases spread evenly over signers, taken from as few of the huge files as possible."""
    table = table.sample(frac=1, random_state=0)
    share = -(-limit // table["participant_id"].nunique())
    files = table["path"].drop_duplicates().tolist()
    chosen = table.assign(order=table["path"].map({p: i for i, p in enumerate(files)})).sort_values("order", kind="stable")
    return chosen.groupby("participant_id").head(share)


def read_phrases(root: Path, limit: int, max_frames: int) -> list[dict]:
    """The active hand of each phrase as normalized right-hand frames, without and with depth.

    Only the 126 hand columns of 1,630 are read, one file at a time, to fit in memory.
    """
    import pandas as pd
    import pyarrow.parquet as pq

    table = choose_phrases(pd.read_csv(root / "train.csv"), limit)
    columns = {side: [f"{axis}_{side}_hand_{i}" for i in range(LANDMARKS) for axis in "xyz"] for side in ("left", "right")}
    clips = []
    for path, group in table.groupby("path", sort=True):
        file = root / path
        available = set(pq.read_schema(file).names)
        missing = [c for side in columns.values() for c in side if c not in available]
        if missing:
            raise ValueError(f"{file} lacks expected columns such as {missing[0]}")
        frames = pd.read_parquet(file, columns=columns["left"] + columns["right"])
        if frames.index.name != "sequence_id":
            raise ValueError(f"{file} is not indexed by sequence_id")
        by_sequence = dict(tuple(frames.groupby(level=0)))
        for row in group.itertuples():
            sequence = by_sequence.get(row.sequence_id)
            if sequence is None:
                continue
            hands = {side: sequence[names].to_numpy(np.float32).reshape(-1, LANDMARKS, CHANNELS) for side, names in columns.items()}
            seen = {side: np.isfinite(h).all(axis=(1, 2)) for side, h in hands.items()}
            side = max(seen, key=lambda s: seen[s].sum())
            phrase = str(row.phrase).upper()
            if seen[side].sum() >= max(8, len(phrase)):
                clips.append({"raw": hands[side][seen[side]], "side": side, "phrase": phrase,
                              "signer": f"kaggle-{row.participant_id}"})
        print(f"{len(clips)} phrases read", flush=True)
    for signer in {c["signer"] for c in clips}:
        own = [c for c in clips if c["signer"] == signer]
        aspect = estimate_aspect(np.concatenate([c["raw"] for c in own])[:20000])
        for clip in own:
            raw = clip.pop("raw")
            for key, use_z in (("x", False), ("xz", True)):
                vectors = normalize_hand(raw, aspect, 1.0, use_z)
                frames, clip["length"] = pack(mirror_hand(vectors) if clip["side"] == "left" else vectors, max_frames)
                clip[key] = frames.astype(np.float16)
    return clips


def hold_frame(speed: np.ndarray, own: np.ndarray, before: int, after: int) -> int | None:
    """The stillest frame near a letter, or None if the hand never settles there.

    `before` and `after` are the frames of the neighbouring letters, which are never crossed.
    """
    first = max(own[0] - HOLD_WINDOW, (before + own[0] + 1) // 2)
    last = min(own[-1] + HOLD_WINDOW, (own[-1] + after) // 2)
    best = first + int(speed[first:last + 1].argmin())
    return best if speed[best] <= np.median(speed) else None


class Reader(nn.Module):
    def __init__(self, symbols: int, width: int = 192):
        super().__init__()
        self.stem = nn.Sequential(nn.Conv1d(LANDMARKS * CHANNELS, width, 5, padding=2), nn.BatchNorm1d(width), nn.GELU(),
                                  nn.Conv1d(width, width, 5, padding=2), nn.BatchNorm1d(width), nn.GELU(), nn.Dropout(0.2))
        self.gru = nn.GRU(width, width, num_layers=2, batch_first=True, bidirectional=True, dropout=0.2)
        self.out = nn.Linear(width * 2, symbols + 1)

    def forward(self, x):
        return self.out(self.gru(self.stem(x.transpose(1, 2)).transpose(1, 2))[0]).log_softmax(-1)


def viterbi(log_probs: np.ndarray, target: list[int]) -> np.ndarray:
    """Best CTC path for a known target. Returns the target position per frame, -1 for blank."""
    states = np.full(2 * len(target) + 1, BLANK)
    states[1::2] = target
    emit = log_probs[:, states]
    # Two equal letters in a row need a blank between them.
    may_skip = np.zeros(len(states), bool)
    may_skip[2:] = (states[2:] != BLANK) & (states[2:] != states[:-2])
    total = np.full(len(states), -np.inf)
    total[:2] = emit[0, :2]
    back = np.zeros(emit.shape, np.int8)
    for t in range(1, len(emit)):
        one = np.concatenate([[-np.inf], total[:-1]])
        two = np.where(may_skip, np.concatenate([[-np.inf] * 2, total[:-2]]), -np.inf)
        options = np.stack([total, one, two])
        back[t] = options.argmax(axis=0)
        total = options.max(axis=0) + emit[t]
    state = len(states) - 1 if total[-1] >= total[-2] else len(states) - 2
    if not np.isfinite(total[state]):
        raise ValueError("phrase is longer than its video")
    path = np.empty(len(emit), int)
    for t in range(len(emit) - 1, -1, -1):
        path[t] = state
        state -= back[t][state]
    return np.where(path % 2 == 1, path // 2, -1)


def edit_distance(a: str, b: str) -> int:
    row = list(range(len(b) + 1))
    for i, ca in enumerate(a, 1):
        previous, row[0] = row[0], i
        for j, cb in enumerate(b, 1):
            previous, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, previous + (ca != cb))
    return row[-1]


def main(argv=None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--kaggle-dir", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--limit", type=int, default=20000, help="phrases to use")
    parser.add_argument("--epochs", type=int, default=25)
    parser.add_argument("--max-frames", type=int, default=384)
    parser.add_argument("--min-confidence", type=float, default=0.6)
    args = parser.parse_args(argv)

    import pandas as pd

    clips = read_phrases(args.kaggle_dir, args.limit, args.max_frames)
    alphabet = sorted({c for clip in clips for c in clip["phrase"]})
    code = {c: i + 1 for i, c in enumerate(alphabet)}
    # The final test signers must not shape the letter labels of the training data either.
    people = pd.read_csv(args.kaggle_dir / "train.csv", usecols=["participant_id"])["participant_id"].unique()
    held_out = set(test_signers(f"kaggle-{p}" for p in people))
    train = [c for c in clips if c["signer"] not in held_out]
    check = [c for c in clips if c["signer"] in held_out]

    where = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    torch.manual_seed(0)
    model = Reader(len(alphabet)).to(where)
    batch = 64
    steps = -(-len(train) // batch)
    optimizer = torch.optim.AdamW(model.parameters(), 2e-3, weight_decay=0.01)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 2e-3, total_steps=max(2, args.epochs * steps))
    loss_fn = nn.CTCLoss(blank=BLANK, zero_infinity=True)
    tensor = lambda group: torch.as_tensor(np.stack([c["x"] for c in group]), dtype=torch.float32, device=where)

    def read(group):
        model.eval()
        with torch.no_grad():
            for start in range(0, len(group), batch):
                part = group[start:start + batch]
                yield from zip(part, model(tensor(part)).float().cpu().numpy())

    for epoch in range(args.epochs):
        model.train()
        order, losses = np.random.default_rng(epoch).permutation(len(train)), []
        for start in range(0, len(train), batch):
            part = [train[i] for i in order[start:start + batch]]
            out = model(tensor(part)).transpose(0, 1).float()
            targets = torch.tensor([code[c] for clip in part for c in clip["phrase"]], device=where)
            loss = loss_fn(out, targets, torch.tensor([c["length"] for c in part]), torch.tensor([len(c["phrase"]) for c in part]))
            optimizer.zero_grad()
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            optimizer.step()
            schedule.step()
            losses.append(loss.item())
        print(f"epoch {epoch}: loss {np.mean(losses):.3f}", flush=True)

    errors = total = 0
    for clip, log_probs in read(check):
        best = log_probs[: clip["length"]].argmax(axis=1)
        text = "".join(alphabet[s - 1] for s, p in zip(best, np.concatenate([[BLANK], best])) if s != BLANK and s != p)
        errors, total = errors + edit_distance(text, clip["phrase"]), total + len(clip["phrase"])

    rows, dropped = [], 0
    for clip, log_probs in read(clips):
        frames, depth, length = clip["x"], clip["xz"], clip["length"]
        try:
            path = viterbi(log_probs[:length], [code[c] for c in clip["phrase"]])
        except ValueError:
            continue
        hand = clip["side"].capitalize()
        moved = np.linalg.norm(np.diff(frames[:length].astype(np.float32).reshape(length, LANDMARKS, CHANNELS), axis=0), axis=2).mean(axis=1)
        # A frame is as fast as the quicker of its two neighbouring steps.
        speed = np.maximum(np.concatenate([moved, [0]]), np.concatenate([[0], moved]))
        for position, letter in enumerate(clip["phrase"]):
            own = np.flatnonzero(path == position)
            chance = np.exp(log_probs[own, code[letter]])
            if letter not in LETTERS or chance.max() < args.min_confidence:
                continue
            earlier, later = np.flatnonzero((path >= 0) & (path < position)), np.flatnonzero(path > position)
            best = hold_frame(speed, own, earlier[-1] if len(earlier) else 0, later[0] if len(later) else length - 1)
            if best is None:
                dropped += 1
            else:
                rows.append((frames[best], depth[best], letter, clip["signer"], hand))
        # One in-between frame per phrase teaches the model when nothing is being spelled.
        blanks = np.flatnonzero((path == -1) & (np.exp(log_probs[:length, BLANK]) > 0.95))
        if len(blanks):
            fastest = blanks[speed[blanks].argmax()]
            rows.append((frames[fastest], depth[fastest], NO_SIGN, clip["signer"], hand))
    if not rows:
        raise SystemExit("No letter passed the confidence limit. Train longer or lower --min-confidence.")
    args.out.parent.mkdir(parents=True, exist_ok=True)
    x, xz, label, signer, hand = (np.array(column) for column in zip(*rows))
    np.savez_compressed(args.out, x=x, xz=xz, label=label, signer=signer, hand=hand)
    print(json.dumps({"phrases": len(clips), "lettersFound": len(rows), "droppedWithoutHold": dropped,
                      "characterErrorRateOnUnseenSigners": round(errors / max(total, 1), 4)}, indent=2))


if __name__ == "__main__":
    main()
