"""Rebuild ml/fixtures/parity_10frames.json: 10 synthetic frames for the parity test.

The hands are random points, not signs. The saved vectors come from the current
TypeScript normalizer. Rerun only after a deliberate change to the contract.
"""
from __future__ import annotations

import json

import numpy as np

from normalize import CONFIG
from parity_test import FIXTURE, METADATA, VECTORS, run_typescript

LANDSCAPE, PORTRAIT = (640, 480), (480, 640)
# (frame size, [(handedness, score, wrist x)]): one entry per frame
CASES = [
    (LANDSCAPE, [("Right", 0.98, 0.4)]),
    (PORTRAIT, [("Right", 0.97, 0.4)]),
    (LANDSCAPE, [("Left", 0.96, 0.6)]),
    (PORTRAIT, [("Left", 0.95, 0.6)]),
    (LANDSCAPE, [("Right", 0.97, 0.3), ("Left", 0.96, 0.7)]),
    (LANDSCAPE, [("Left", 0.99, 0.7), ("Right", 0.91, 0.3)]),  # reversed detection order
    (PORTRAIT, [("Right", 0.93, 0.3), ("Left", 0.98, 0.7)]),
    (LANDSCAPE, [("Right", 0.9, 0.7), ("Right", 0.8, 0.3)]),  # same label: slot conflict
    (PORTRAIT, [("Left", 0.8, 0.7), ("Left", 0.9, 0.3)]),
    ((1280, 720), []),  # no hand
]


def main() -> None:
    rng = np.random.default_rng(0)
    frames = []
    for i, ((width, height), hands) in enumerate(CASES):
        observed = []
        for handedness, score, wrist_x in hands:
            points = [wrist_x, 0.7, 0.0] + rng.uniform([-0.15, -0.4, -0.1], [0.15, 0.0, 0.1], (21, 3))
            points[0] = [wrist_x, 0.7, 0.0]
            observed.append({"handedness": handedness, "score": score, "landmarks": points.tolist()})
        frames.append({
            "frameIndex": i, "timestampMs": i * 33, "source": "test-fixture",
            "width": width, "height": height, "hands": observed,
            "hasGlove": False, "glove12": None,
        })

    data = {
        "platform": "Gesturely",
        "schemaVersion": CONFIG["schemaVersion"],
        "normalizerVersion": CONFIG["normalizerVersion"],
        "landmarkModel": None,
        "layout": CONFIG["activeLayout"],
        "language": CONFIG["language"],
        "dialect": CONFIG["dialect"],
        "packId": CONFIG["packId"],
        "label": "PARITY-FIXTURE",
        "source": "test-fixture",
        "hasGlove": False,
        "primaryHand": CONFIG["slots"]["primaryHand"],
        "mirrorLeftToRight": CONFIG["slots"]["mirrorLeftToRight"],
        "frameCount": len(frames),
        "frames": frames,
    }
    for frame, output in zip(frames, run_typescript(data)):
        frame.update({key: output[key] for key in METADATA + VECTORS})
    FIXTURE.write_text(json.dumps(data) + "\n")
    print(f"wrote {FIXTURE}")


if __name__ == "__main__":
    main()
