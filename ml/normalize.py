"""Hand normalizer for training. Must match lib/normalizeLandmarks.ts.

Both read config/landmark-config.json. Run ml/parity_test.py after changing either.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

CONFIG = json.loads(
    (Path(__file__).resolve().parent.parent / "config" / "landmark-config.json").read_text()
)
_HAND = CONFIG["hand"]
_SLOTS = CONFIG["slots"]
LANDMARKS = _HAND["landmarkCount"]
HAND_FLOATS = LANDMARKS * _HAND["coordsPerLandmark"]


def normalize_hand(landmarks, width, height) -> np.ndarray:
    """Raw (..., 21, 3) MediaPipe landmarks -> (..., 63) floats. Accepts batches.

    x is divided by frame width and y by height, with z on x's scale, so x and z are
    multiplied by width / height to put all three axes in the same unit.
    """
    points = np.asarray(landmarks, dtype=np.float64)
    if points.shape[-2:] != (LANDMARKS, _HAND["coordsPerLandmark"]):
        raise ValueError(f"expected (..., {LANDMARKS}, 3) landmarks, got {points.shape}")
    width = np.asarray(width, dtype=np.float64)
    height = np.asarray(height, dtype=np.float64)
    if not (np.all(width > 0) and np.all(height > 0)):
        raise ValueError("normalize_hand needs real frame dimensions")

    aspect = width / height
    axis_scale = np.stack([aspect, np.ones_like(aspect), aspect], axis=-1)[..., None, :]
    centered = (points - points[..., [_HAND["wristIndex"]], :]) * axis_scale
    palm = np.linalg.norm(centered[..., _HAND["palmIndex"], :], axis=-1)
    scale = np.maximum(palm, _HAND["minPalmLength"])[..., None, None]
    return (centered / scale).reshape(*points.shape[:-2], HAND_FLOATS)


def mirror_hand(vector63: np.ndarray) -> np.ndarray:
    """Flip a hand vector left-to-right.

    WARNING: only for the single-hand alphabet or signs that are truly symmetric.
    Mirroring other signs can change their direction or location, and so their meaning.
    """
    out = np.array(vector63, dtype=np.float64)
    out[..., 0::3] *= -1
    return out


def normalize_frame(
    hands, width, height, primary_hand: str | None = None, mirror_left_to_right: bool | None = None
) -> dict:
    """One exported frame's `hands` -> the same fields normalizeHandsFrame() returns.

    mirror_left_to_right (off by default) only affects primary63. See mirror_hand().
    """
    order = _SLOTS["order"]
    ranked = sorted(
        (h for h in hands if len(h["landmarks"]) >= LANDMARKS), key=lambda h: -h["score"]
    )[:2]
    slots: list = [None, None]
    conflict = len(ranked) == 2 and ranked[0]["handedness"] == ranked[1]["handedness"]
    if conflict:
        # Scores jitter between frames; image position does not. See assignSlots() in TS.
        first, second = sorted(ranked, key=lambda h: h["landmarks"][_HAND["wristIndex"]][0])
        slots[order.index("Right")], slots[order.index("Left")] = first, second
    else:
        for hand in ranked:
            slots[order.index(hand["handedness"])] = hand

    vectors = [
        np.zeros(HAND_FLOATS) if h is None else normalize_hand(h["landmarks"], width, height)
        for h in slots
    ]
    preferred = order.index(primary_hand or _SLOTS["primaryHand"])
    active = preferred if slots[preferred] is not None else 1 - preferred
    handedness = slots[active]["handedness"] if slots[active] else None
    if mirror_left_to_right is None:
        mirror_left_to_right = _SLOTS["mirrorLeftToRight"]
    mirrored = mirror_left_to_right and handedness == "Left"
    return {
        "vector126": np.concatenate(vectors),
        "primary63": mirror_hand(vectors[active]) if mirrored else vectors[active],
        "primaryMirrored": mirrored,
        "slotPresent": [h is not None for h in slots],
        "slotHandedness": [h["handedness"] if h else None for h in slots],
        "slotConflict": conflict,
        "primaryHandedness": handedness,
    }


def load_export(path, allowed_sources=("mediapipe-live",)) -> dict:
    """Load a /record export. By default only real tracking is accepted, so synthetic,
    mixed or outdated files cannot reach training by accident."""
    data = json.loads(Path(path).read_text())
    for key in ("schemaVersion", "normalizerVersion"):
        if data.get(key) != CONFIG[key]:
            raise ValueError(f"{key} is {data.get(key)}, need {CONFIG[key]}")
    if data.get("layout") != CONFIG["activeLayout"]:
        raise ValueError(f"layout is {data.get('layout')}, need {CONFIG['activeLayout']}")
    if data.get("language") not in CONFIG["supportedLanguages"]:
        raise ValueError(f"unknown language {data.get('language')}")
    frames = data.get("frames") or []
    if not frames or len(frames) != data.get("frameCount"):
        raise ValueError("frameCount does not match the frames")
    if any(frame.get("source") != data.get("source") for frame in frames):
        raise ValueError("frames come from mixed sources")
    if data["source"] not in allowed_sources:
        raise ValueError(f"source is {data['source']}, allowed: {', '.join(allowed_sources)}")
    if any(frame["hasGlove"] != (frame["glove12"] is not None) for frame in frames):
        raise ValueError("hasGlove does not match glove12")
    return data
