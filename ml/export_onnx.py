"""Export the evaluated model for the browser.

    python3 ml/export_onnx.py words

Checks that ONNX and PyTorch agree, tries INT8, and writes public/models/<stage>.onnx with
its card. For models trained and evaluated on real signing it also updates
config/metrics.json, the only source of accuracy figures in the app. Models from the
synthetic smoke test never touch either place.
"""
from __future__ import annotations

import argparse
import hashlib
import inspect
import json
import platform
import shutil
import statistics
import time
from pathlib import Path

import numpy as np
import torch

from common import REAL, ROOT, RUNS_DIR, load_dataset, split_signers
from normalize import CONFIG

OPSET = 17
MAX_ABS_DIFF = 1e-4
# INT8 is used only if validation accuracy drops by no more than this
MAX_INT8_DROP = 0.005
# On unseen signers a model must beat the plain linear classifier by this much to be installed
MIN_GAIN = 0.03


def export(model, shape: tuple, path: Path) -> None:
    model = model.cpu().eval()
    mask = torch.ones(shape[:2])
    words = shape[1] > 1
    options = {"dynamo": False} if "dynamo" in inspect.signature(torch.onnx.export).parameters else {}
    torch.onnx.export(
        model, (torch.zeros(shape), mask) if words else (torch.zeros(shape),), str(path),
        input_names=["frames", "mask"] if words else ["frames"], output_names=["logits", "embedding"],
        opset_version=OPSET, **options,
    )


def session(path: Path):
    import onnxruntime as ort

    options = ort.SessionOptions()
    options.intra_op_num_threads = 1  # like the browser
    options.log_severity_level = 3
    return ort.InferenceSession(str(path), options, providers=["CPUExecutionProvider"])


def run_onnx(active, x: np.ndarray) -> list:
    feeds = {"frames": x.astype(np.float32), "mask": np.ones(x.shape[:2], np.float32)}
    return active.run(["logits", "embedding"], {i.name: feeds[i.name] for i in active.get_inputs()})


def cpu_milliseconds(path: Path, shape: tuple, runs: int = 50) -> float:
    active, x = session(path), np.random.default_rng(0).normal(size=shape)
    times = []
    for _ in range(runs + 5):
        started = time.perf_counter()
        run_onnx(active, x)
        times.append((time.perf_counter() - started) * 1000)
    return statistics.median(times[5:])


def main(argv=None) -> None:
    from augment import sample_frames
    from train import frames_for, load_run

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("stage", choices=["letters", "words"])
    parser.add_argument("--run", type=Path)
    parser.add_argument("--root", type=Path, default=ROOT, help="where to write public/, config/ and ml/artifacts/")
    args = parser.parse_args(argv)
    folder = args.run or RUNS_DIR / args.stage
    model, run = load_run(folder)
    evaluation = json.loads((folder / "evaluation.json").read_text())
    meta = run["meta"]
    real = meta["trainingData"] == REAL and evaluation["trainingData"] == REAL
    if not real and args.root.resolve() == ROOT:
        raise SystemExit("This is a synthetic smoke-test model. It must not be installed in the app.")

    gain = evaluation["macroF1"] - evaluation["baseline"]["macroF1"]
    if real and gain < MIN_GAIN:
        raise SystemExit(f"Not exported: macro-F1 on unseen signers is only {gain:+.3f} from the linear baseline.")

    frames = frames_for(args.stage)
    shape = (1, frames, run["keypoints"], 3)
    fp32 = folder / "model.fp32.onnx"
    export(model, shape, fp32)

    data = load_dataset(run["data"])
    pool = data.select(split_signers(data)[0])
    val = pool.select(np.flatnonzero(np.isin(pool.signer, run["valSigners"]))[:2000])
    x = sample_frames(torch.as_tensor(val.x, dtype=torch.float32), torch.as_tensor(val.length), frames, None).numpy()

    active = session(fp32)
    worst = 0.0
    for clip in x[:64]:
        with torch.no_grad():
            expected = model(torch.as_tensor(clip[None]), torch.ones(1, frames))
        for a, b in zip(expected, run_onnx(active, clip[None])):
            worst = max(worst, float(np.abs(a.numpy() - b).max()))
    if not worst < MAX_ABS_DIFF:
        raise SystemExit(f"ONNX and PyTorch differ by {worst:.2e}, limit {MAX_ABS_DIFF}")

    from onnxruntime.quantization import QuantType, quantize_dynamic

    int8 = folder / "model.int8.onnx"
    quantize_dynamic(str(fp32), str(int8), weight_type=QuantType.QInt8, op_types_to_quantize=["MatMul", "Gemm"])
    versions = {}
    for name, path in (("fp32", fp32), ("int8", int8)):
        active = session(path)
        top = np.array([run_onnx(active, clip[None])[0][0].argmax() for clip in x])
        versions[name] = {"bytes": path.stat().st_size, "cpuMs": round(cpu_milliseconds(path, shape), 3),
                          "validationTop1": float((top == val.y).mean())}
    small, exact = versions["int8"], versions["fp32"]
    use_int8 = small["bytes"] < exact["bytes"] and exact["validationTop1"] - small["validationTop1"] <= MAX_INT8_DROP
    chosen = "int8" if use_int8 else "fp32"
    source = int8 if use_int8 else fp32

    # A content hash in the version and file name keeps browsers from mixing old and new files.
    digest = hashlib.sha256(source.read_bytes()).hexdigest()[:8]
    version = f"{meta['language']}-{args.stage}-{run['config']['model']}-{digest}"
    card = {
        "stage": args.stage, "modelVersion": version, "modelFile": f"{args.stage}.{digest}.onnx",
        "normalizerVersion": meta["normalizerVersion"], "language": meta["language"], "dialect": CONFIG["dialect"],
        "trainingData": meta["trainingData"], "labels": run["labels"], "inputShape": list(shape[1:]),
        "subset": meta["subset"], "useZ": meta["useZ"],
        "temperature": evaluation["temperature"], "threshold": evaluation["threshold"],
        "precision": chosen, "onnxMaxAbsDiff": worst, "versions": versions, "labelSource": meta["labelSource"],
        "evaluation": {k: evaluation[k] for k in (
            "samples", "signers", "top1", "top3", "macroF1", "worstClass", "worstClassF1", "signerSpread",
            "byActiveHand", "baseline", "calibrationError", "thresholdReachedTarget", "acceptedShare", "acceptedPrecision")},
        "limits": (["Letter labels were found by a machine. Confirm accuracy on isolated /record letters from signers who were not in training.",
                    "J and Z need movement and are left out."] if args.stage == "letters" else
                   ["Isolated signs only, not continuous signing."]) + ["Not yet reviewed by a fluent signer."],
        "benchmarkMachine": f"{platform.system()} {platform.machine()}, 1 thread",
    }
    models, artifacts = args.root / "public" / "models", args.root / "ml" / "artifacts"
    for target in (models, artifacts):
        target.mkdir(parents=True, exist_ok=True)
    for old in models.glob(f"{args.stage}.*.onnx"):
        old.unlink()
    shutil.copy(source, models / card["modelFile"])
    text = json.dumps(card, indent=2) + "\n"
    (models / f"{args.stage}.card.json").write_text(text)
    (artifacts / f"{args.stage}.model-card.json").write_text(text)

    if real:
        path = args.root / "config" / "metrics.json"
        metrics = json.loads(path.read_text())
        metrics["updatedAt"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
        metrics[args.stage] = {"modelVersion": version, "labelSource": meta["labelSource"], "classes": len(run["labels"]),
                               **card["evaluation"],
                               "onnxBytes": versions[chosen]["bytes"], "cpuMs": versions[chosen]["cpuMs"],
                               "benchmarkMachine": card["benchmarkMachine"]}
        path.write_text(json.dumps(metrics, indent=2) + "\n")
    print(json.dumps({"model": version, "precision": chosen, "maxAbsDiff": worst, **versions}, indent=2))


if __name__ == "__main__":
    main()
