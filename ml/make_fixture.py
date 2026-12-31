"""Rebuild ml/fixtures/sample_10_frames.json: 10 synthetic frames for the parity test.

The points are random, not signs. The saved vectors come from the current TypeScript
normalizer. Rerun only after a deliberate change to the contract.
"""
from __future__ import annotations

import json

import numpy as np

from normalize import CONFIG
from parity_test import FIXTURE, METADATA, VECTORS, run_typescript

LANDSCAPE, PORTRAIT = (640, 480), (480, 640)
# (frame size, [(handedness, score, wrist x)], word mode with pose and face)
CASES = [
    (LANDSCAPE, [("Right", 0.98, 0.4)], False),
    (PORTRAIT, [("Right", 0.97, 0.4)], False),
    (LANDSCAPE, [("Left", 0.96, 0.6)], False),
    (PORTRAIT, [("Left", 0.95, 0.6)], False),
    (LANDSCAPE, [("Left", 0.99, 0.7), ("Right", 0.91, 0.3)], True),
    (PORTRAIT, [("Right", 0.93, 0.3), ("Left", 0.98, 0.7)], True),
    (PORTRAIT, [("Right", 0.93, 0.3)], True),
    (LANDSCAPE, [("Right", 0.9, 0.7), ("Right", 0.8, 0.3)], False),  # slot conflict
    ((1280, 720), [], True),  # body visible, no hands
    ((1280, 720), [], False),  # nothing visible
]


def main() -> None:
    rng = np.random.default_rng(0)

    def cloud(count, center, spread):
        points = np.asarray(center) + rng.uniform(-1, 1, (count, 3)) * spread
        return np.round(points, 6)

    frames = []
    for i, ((width, height), hands, word_mode) in enumerate(CASES):
        observed = []
        for handedness, score, wrist_x in hands:
            points = cloud(21, [wrist_x, 0.5, 0], [0.15, 0.2, 0.1])
            points[0] = [wrist_x, 0.7, 0]
            observed.append({"handedness": handedness, "score": score, "landmarks": points.tolist()})
        pose = cloud(33, [0.5, 0.6, 0], [0.3, 0.3, 0.2])
        pose[11], pose[12] = [0.65, 0.5, -0.1], [0.35, 0.51, -0.12]
        # The no-hands word frame also has no face, to cover that path.
        frames.append({
            "frameIndex": i, "timestampMs": i * 33, "source": "test-fixture",
            "width": width, "height": height, "hands": observed,
            "pose": pose.tolist() if word_mode else None,
            "face": cloud(478, [0.5, 0.3, 0], [0.1, 0.15, 0.05]).tolist() if word_mode and hands else None,
            "hasGlove": False, "glove": None,
        })
    for frame, output in zip(frames, run_typescript(frames)):
        frame.update({key: output[key] for key in METADATA + VECTORS})

    data = {
        "platform": "Gesturely",
        "schemaVersion": CONFIG["schemaVersion"],
        "normalizerVersion": CONFIG["normalizerVersion"],
        "language": CONFIG["language"],
        "dialect": CONFIG["dialect"],
        "packId": CONFIG["packId"],
        "label": "PARITY-FIXTURE",
        "source": "test-fixture",
        "frameCount": len(frames),
        "frames": frames,
    }
    FIXTURE.write_text(json.dumps(data) + "\n")
    print(f"wrote {FIXTURE}")


if __name__ == "__main__":
    main()
