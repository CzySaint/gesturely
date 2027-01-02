"""Run the whole training pipeline on random numbers, in a temporary folder.

    python3 ml/smoke_test.py

This proves the code runs: file formats, shapes, gradients, logging, export and the browser
runtime. The scores it prints mean nothing, and nothing it makes can reach the app.
"""
from __future__ import annotations

import json
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import numpy as np
import pandas as pd
import torch

import align_letters
import data_prep
import evaluate
import export_onnx
import finetune_ksl
import preflight
import search
from augment import AugmentConfig, augment, cut_mix, mirror, mirror_order, sample_frames
from common import ROOT, load_dataset, split_signers
from models import LETTER_MODELS, WORD_MODELS, build_model
from normalize import CONFIG, resample_indices
from train import load_run

sys.path.insert(0, str(ROOT / "ml" / "kaggle"))
import train_fingerspelling_v2 as v2

rng = np.random.default_rng(0)
GROUPS = {"face": 468, "left_hand": 21, "pose": 33, "right_hand": 21}
SIGNERS = 5


def step(name: str) -> None:
    print(f"\n== {name} ({time.perf_counter() - STARTED:.0f}s)", flush=True)


def rigid_hands(count: int, aspect: float) -> np.ndarray:
    """One rigid hand at random angles, stored with the frame shape divided out."""
    shape = rng.normal(size=(21, 3)) * 0.05
    shape[[0, 5, 9, 17]] = [[0, 0, 0], [-0.03, -0.1, 0], [0, -0.11, 0], [0.04, -0.09, 0]]
    angle, tilt = rng.uniform(-1.5, 1.5, count), rng.normal(0, 0.15, (count, 2))
    c, s = np.cos(angle), np.sin(angle)
    flat = shape[None, :, :2] * (1 - tilt[:, None] ** 2)
    xy = np.stack([flat[..., 0] * c[:, None] - flat[..., 1] * s[:, None],
                   flat[..., 0] * s[:, None] + flat[..., 1] * c[:, None]], -1)
    xy[..., 0] /= aspect
    return np.concatenate([xy + 0.5, np.zeros((count, 21, 1))], -1)


def fake_asl_signs(root: Path) -> None:
    signs = [p["kaggleLabel"] for p in data_prep.load_prompts("asl") if p.get("kaggleLabel")] + ["elephant", "zebra"]
    rows = []
    for signer in range(SIGNERS):
        for i, sign in enumerate(signs):
            frames, name = int(rng.integers(8, 40)), f"train_landmark_files/{signer}/{i}.parquet"
            parts = []
            for kind, count in GROUPS.items():
                points = rigid_hands(frames, 0.75) if "hand" in kind else 0.5 + rng.normal(size=(frames, count, 3)) * 0.1
                if kind == "left_hand":
                    points[:] = np.nan
                if kind == "right_hand":
                    points[: frames // 4] = np.nan  # hand not raised yet
                parts.append(pd.DataFrame({
                    "frame": np.repeat(np.arange(frames) + 20, count).astype("int16"), "type": kind,
                    "landmark_index": np.tile(np.arange(count), frames).astype("int16"),
                    **{axis: points[..., a].ravel() for a, axis in enumerate("xyz")}}))
            (root / name).parent.mkdir(parents=True, exist_ok=True)
            pd.concat(parts).sort_values("frame", kind="stable").to_parquet(root / name)
            rows.append({"path": name, "participant_id": signer, "sequence_id": signer * 1000 + i, "sign": sign})
    pd.DataFrame(rows).to_csv(root / "train.csv", index=False)


def fake_fingerspelling(root: Path) -> None:
    columns = [f"{axis}_{kind}_{i}" for kind, n in GROUPS.items() for i in range(n) for axis in "xyz"]
    rows, parts = [], []
    for sequence in range(40):
        phrase = "".join(rng.choice(list("abcdeij 12"), 6))
        frames = 60
        table = pd.DataFrame(np.nan, index=pd.Index([sequence] * frames, name="sequence_id"), columns=columns, dtype="float32")
        side = "left" if sequence % 4 == 0 else "right"
        table[[c for c in columns if f"_{side}_hand_" in c]] = rigid_hands(frames, 0.75).reshape(frames, -1)
        parts.append(table)
        rows.append({"path": "train_landmarks/1.parquet", "file_id": 1, "sequence_id": sequence,
                     "participant_id": sequence % SIGNERS, "phrase": phrase})
    (root / "train_landmarks").mkdir(parents=True)
    pd.concat(parts).to_parquet(root / "train_landmarks" / "1.parquet")
    pd.DataFrame(rows).to_csv(root / "train.csv", index=False)
    (root / "character_to_prediction_index.json").write_text(json.dumps({c: i for i, c in enumerate(" 0123456789abcdefghijklmnopqrstuvwxyz")}))


def fake_contributions(path: Path) -> None:
    """Approved clips as /review exports them: one take per line, raw points only."""
    with path.open("w") as out:
        for signer in range(SIGNERS):
            for label in ("A", "J", "Z", "_"):
                frames = []
                for t, hand in enumerate(rigid_hands(12, 1.0)):
                    frames.append({"frameIndex": t, "timestampMs": t * 33, "source": "test-fixture", "width": 640, "height": 480,
                                   "hands": [{"handedness": "Right", "score": 0.9, "landmarks": hand.tolist()}],
                                   "pose": (0.5 + rng.normal(size=(33, 3)) * 0.1).tolist(),
                                   "face": (0.5 + rng.normal(size=(478, 3)) * 0.1).tolist()})
                out.write(json.dumps({"schemaVersion": CONFIG["schemaVersion"], "normalizerVersion": CONFIG["normalizerVersion"],
                                      "tracker": "words", "language": "asl", "label": label, "source": "test-fixture",
                                      "metadata": {"consentGiven": True, "signerId": f"contributor-{signer}"},
                                      "frameCount": len(frames), "frames": frames}) + "\n")


def check_v2(tmp: Path) -> None:
    config = v2.V2Config()
    near = np.random.default_rng(1)
    assert v2.steps_needed("aab") == 4 and v2.output_steps(7) == 4
    clip = np.arange(40, dtype=np.float32)[:, None, None] * np.ones((1, 118, 2), np.float32)
    for _ in range(50):
        x, text = v2.cut_phrases((clip, "abcdef"), (-clip, "uvwxyz"), 384, near)
        assert set(text) <= set("abcdefuvwxyz") and v2.output_steps(len(x)) >= v2.steps_needed(text)
        assert len(v2.stretch(clip, 0.3, 45, near)) <= 45
    learn, tune, test = v2.split_people(f"p{i}" for i in range(20))
    assert learn and tune and test and len(learn | tune | test) == len(learn) + len(tune) + len(test) == 20

    # Padding must not change the answer, or phrases would read differently in every batch.
    model = v2.PhraseReader(5, config).eval()
    x = torch.randn(1, 41, 118, 3)
    with torch.no_grad():
        alone, _ = model(x, torch.ones(1, 41))
        padded, steps = model(torch.cat([x, torch.zeros(1, 20, 118, 3)], 1), torch.cat([torch.ones(1, 41), torch.zeros(1, 20)], 1))
    assert steps.sum() == alone.shape[1] == 21 and torch.allclose(alone, padded[:, :21], atol=1e-3), "padding changes the answer"

    root, run = tmp / "asl-fingerspelling", tmp / "runs" / "v2"
    table = pd.read_csv(root / "train.csv")
    table.assign(participant_id=table["participant_id"] + 3).to_csv(root / "supplemental_metadata.csv", index=False)
    fake_contributions(tmp / "approved_export.jsonl")
    common = ["--out", str(run), "--epochs", "1", "--batch", "8", "--smoke-test"]
    v2.main(["ctc", "--kaggle-dir", str(root), *common])
    v2.main(["letters", "--exports", str(tmp / "approved_export.jsonl"), "--encoder", str(run / "ctc.pt"), *common])
    for name in ("ctc", "letters"):
        assert json.loads((run / f"{name}.json").read_text())["trainingData"] == "synthetic-smoke-test"
    data_prep.main(["letters", "--smoke-test", "--takes", str(tmp / "approved_export.jsonl"), "--out", str(tmp / "contributed.npz")])
    assert load_dataset(tmp / "contributed.npz").labels == ["A", "_"], "version 1 must leave out moving letters"


def check_pieces() -> None:
    estimated = data_prep.estimate_aspect(rigid_hands(2000, 0.75))
    assert abs(estimated - 0.75) < 0.05, f"aspect estimate {estimated}"

    x = torch.randn(3, 50, 83, 3)
    picked = sample_frames(x, torch.tensor([50, 20, 7]), 32, None)
    for row, length in enumerate((50, 20, 7)):
        assert torch.equal(picked[row], x[row, resample_indices(length, 32)]), "resampling differs from the app"
    assert torch.equal(mirror(mirror(x, "holistic83"), "holistic83"), x)
    order = mirror_order("holistic83")
    assert sorted(order) == list(range(83)) and order[:21] == list(range(21, 42))
    x[:, :, :21] = 0
    out = augment(x, AugmentConfig(), "holistic83", torch.zeros(3, dtype=torch.bool))
    assert out.shape == x.shape and torch.isfinite(out).all() and (out[:, :, :21] == 0).all()

    for names, keypoints, frames in ((LETTER_MODELS, 21, 1), (WORD_MODELS, 130, 32)):
        for name in names:
            for use_z in (False, True):
                model = build_model(name, 7, use_z, keypoints, frames, motion=2 if use_z else 0)
                logits, embedding = model(torch.randn(4, frames, keypoints, 3), torch.ones(4, frames))
                logits.sum().backward()
                assert logits.shape == (4, 7) and torch.allclose(embedding.norm(dim=1), torch.ones(4))
                assert all(p.grad is not None and torch.isfinite(p.grad).all() for p in model.parameters()), name

    # A still hand that vanishes for one frame has not moved.
    still = torch.randn(1, 1, 83, 3).expand(1, 8, 83, 3).clone()
    still[:, 4, :21] = 0
    stem = build_model("pool", 7, True, 83, 8, motion=2).stem
    seen = []
    stem.project.register_forward_pre_hook(lambda _, inputs: seen.append(inputs[0]))
    stem(still, torch.ones(1, 8))
    assert (seen[0][..., 83 * 3:-2] == 0).all(), "a hidden hand counts as movement"
    mixed, other, share = cut_mix(x)
    swapped = [torch.equal(mixed[:, t], x[other][:, t]) and not torch.equal(mixed[:, t], x[:, t]) for t in range(x.shape[1])]
    assert torch.equal(other, torch.arange(len(x))) or sum(swapped) == round(share * x.shape[1]), "CutMix label share is wrong"

    def result(top1, parameters):
        return search.Result(Path("a"), None, parameters, True, {str(i): top1 + 0.01 * (i % 2) for i in range(6)})

    small, similar, large, clear = result(0.8, 100), result(0.802, 105), result(0.805, 1000), result(0.85, 2000)
    assert search.promote([large, small]) is small, "a larger model won without a clear gain"
    assert search.promote([small, similar]) is similar and search.promote([large, clear, small]) is clear

    # A known path: A, blank, A, B. The repeated letter must be kept apart by the blank.
    log_probs = np.log(np.full((4, 3), 0.05))
    log_probs[[0, 1, 2, 3], [1, 0, 1, 2]] = np.log(0.9)
    assert align_letters.viterbi(log_probs, [1, 1, 2]).tolist() == [0, -1, 1, 2]
    speed = np.array([9, 9, 1, 9, 9, 9, 1, 1, 1, 1.0])
    assert align_letters.hold_frame(speed, np.array([4]), 0, 7) == 2, "should find the hold beside the letter"
    assert align_letters.hold_frame(speed, np.array([5]), 4, 6) is None, "should not borrow the next letter's hold"
    assert align_letters.edit_distance("kitten", "sitting") == 3


def browser_check(stage: str, run: Path, models: Path) -> None:
    card = json.loads((models / f"{stage}.card.json").read_text())
    model, _ = load_run(run)
    frames = torch.randn(1, *card["inputShape"])
    with torch.no_grad():
        logits, embedding = model(frames, torch.ones(frames.shape[:2]))
    reference = models / "reference.json"
    # INT8 rounds on purpose, so only the full-precision model is compared tightly.
    reference.write_text(json.dumps({"shape": list(frames.shape), "frames": frames.flatten().tolist(),
                                     "logits": logits.flatten().tolist(), "embedding": embedding.flatten().tolist(),
                                     "tolerance": 1e-3}))
    for path, exact in ((run / "model.fp32.onnx", True), (run / "model.int8.onnx", False)):
        if not exact:
            data = json.loads(reference.read_text())
            reference.write_text(json.dumps({**data, "tolerance": 3.0}))
        subprocess.run(["node", str(ROOT / "ml" / "check_onnx_web.mjs"), str(path), str(reference)], check=True, cwd=ROOT)


def main() -> None:
    protected = [ROOT / "config" / "metrics.json", *sorted((ROOT / "public" / "models").glob("*"))]
    before = [p.read_bytes() for p in protected]
    step("Shapes, gradients, augmentation, aspect estimate, alignment")
    check_pieces()

    with tempfile.TemporaryDirectory() as folder:
        tmp = Path(folder)
        app = tmp / "app"
        (app / "config").mkdir(parents=True)
        (app / "config" / "metrics.json").write_text(before[0].decode())
        log = tmp / "experiments.jsonl"

        step("Preflight on files shaped like Kaggle's")
        fake_asl_signs(tmp / "asl-signs")
        fake_fingerspelling(tmp / "asl-fingerspelling")
        preflight.main(["--signs", str(tmp / "asl-signs"), "--spelling", str(tmp / "asl-fingerspelling")])

        step("Words: data preparation")
        files = []
        for subset, z in (("holistic83", "--no-use-z"), ("holistic130", "--use-z")):
            files.append(tmp / f"words-{subset}.npz")
            data_prep.main(["words", "--smoke-test", "--kaggle-dir", str(tmp / "asl-signs"), "--subset", subset, z,
                            "--cache", str(tmp / "clips"), "--out", str(files[-1])])
        data = load_dataset(files[0])
        pool, test = split_signers(data)
        assert not set(data.signer[pool]) & set(data.signer[test]), "a test signer is also in training"

        step("Letters: alignment and data preparation")
        align_letters.main(["--kaggle-dir", str(tmp / "asl-fingerspelling"), "--out", str(tmp / "aligned.npz"),
                            "--epochs", "1", "--min-confidence", "0", "--max-frames", "64"])
        letters = [tmp / "letters.npz", tmp / "letters-z.npz"]
        for file, z in zip(letters, ("--no-use-z", "--use-z")):
            data_prep.main(["letters", "--smoke-test", "--alignments", str(tmp / "aligned.npz"), z, "--out", str(file)])
            assert not {"J", "Z"} & set(load_dataset(file).labels)
        depth = [np.abs(load_dataset(file).x[..., 2]).sum() for file in letters]
        assert depth[0] == 0, "letters without depth still carry depth"

        for stage, inputs in (("letters", letters), ("words", files)):
            step(f"{stage}: one-epoch search, evaluation and export")
            run = tmp / "runs" / stage
            search.main([stage, "--data", *map(str, inputs), "--epochs", "1", "--folds", "2", "--pretrain-epochs", "1",
                         "--max-minutes", "5", "--log", str(log), "--out", str(run),
                         *(["--signs-dir", str(tmp / "asl-signs"), "--cache", str(tmp / "clips")] if stage == "words" else [])])
            evaluate.main([stage, "--run", str(run)])
            export_onnx.main([stage, "--run", str(run), "--root", str(app)])
            browser_check(stage, run, app / "public" / "models")
            try:
                export_onnx.main([stage, "--run", str(run)])
            except SystemExit as refusal:
                assert "synthetic" in str(refusal)
            else:
                raise AssertionError("a synthetic model was installed in the app")

        step("Fingerspelling v2: phrases, then letters from contributed clips")
        check_v2(tmp)

        step("KSL fine-tuning")
        run = tmp / "runs" / "words"
        source = load_dataset(torch.load(run / "best.pt", map_location="cpu")["data"])
        ksl = source.select(np.flatnonzero(source.y < 6))
        ksl.labels, ksl.meta = ksl.labels[:6], {**ksl.meta, "language": "ksl"}
        ksl.save(tmp / "ksl.npz")
        finetune_ksl.main(["--data", str(tmp / "ksl.npz"), "--from-run", str(run), "--out", str(tmp / "runs" / "ksl"), "--epochs", "1"])

        trials = [json.loads(line) for line in log.read_text().splitlines()]
        needed = {"model", "parameters", "features", "augmentation", "seed", "top1", "top3", "macroF1", "worstClassF1",
                  "onnxBytes", "int8Bytes", "cpuMs", "confusedPairs", "lossGap", "trainTop1", "tier", "motion"}
        assert not [t for t in trials if t["kind"] == "failed"], "a trial failed"
        assert {"features", "motion", "model", "recipe", "pretrained"} <= {t["kind"] for t in trials}
        assert all(needed <= set(t) for t in trials if t["kind"] != "baseline")
        assert {t["trainingData"] for t in trials} == {"synthetic-smoke-test"}
        assert (app / "config" / "metrics.json").read_bytes() == before[0], "a synthetic run changed the scores"

    assert before == [p.read_bytes() for p in protected], "the smoke test changed app files"
    step(f"PASS: {len(trials)} trials logged, app untouched. Scores above are from random data and mean nothing")


STARTED = time.perf_counter()
if __name__ == "__main__":
    main()
