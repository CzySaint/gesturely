"""Landmark normalizer for training. Must match lib/normalizeLandmarks.ts.

Both read config/landmark-config.json. Run ml/parity_test.py after changing either.
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

CONFIG = json.loads(
    (Path(__file__).resolve().parent.parent / "config" / "landmark-config.json").read_text()
)
HAND = CONFIG["hand"]
SLOTS = CONFIG["slots"]
STAGE_B = CONFIG["stageB"]
LANDMARKS = HAND["landmarkCount"]
CHANNELS = HAND["channels"]
GROUP_SIZES = {"face": 478, "pose": 33, "leftHand": LANDMARKS, "rightHand": LANDMARKS}


def _aspect_axes(width, height) -> np.ndarray:
    """Per-axis multipliers that put x, y and z in units of frame height."""
    width, height = np.asarray(width, np.float64), np.asarray(height, np.float64)
    if not (np.all(width > 0) and np.all(height > 0)):
        raise ValueError("normalizing needs real frame dimensions")
    aspect = width / height
    return np.stack([aspect, np.ones_like(aspect), aspect], axis=-1)[..., None, :]


def _use_z(use_z) -> bool:
    return CONFIG["useZ"] if use_z is None else use_z


def normalize_hand(landmarks, width, height, use_z: bool | None = None) -> np.ndarray:
    """Raw (..., 21, 3) MediaPipe landmarks -> (..., 63). Accepts batches."""
    points = np.array(landmarks, dtype=np.float64)
    if points.shape[-2:] != (LANDMARKS, CHANNELS):
        raise ValueError(f"expected (..., {LANDMARKS}, {CHANNELS}) landmarks, got {points.shape}")
    points = points * _aspect_axes(width, height)
    if not _use_z(use_z):
        points[..., 2] = 0.0
    points -= points[..., [HAND["wristIndex"]], :].copy()
    palm = np.linalg.norm(points[..., HAND["palmIndex"], :], axis=-1)
    points /= np.maximum(palm, HAND["minScale"])[..., None, None]
    return points.reshape(*points.shape[:-2], LANDMARKS * CHANNELS)


def mirror_hand(vector63: np.ndarray) -> np.ndarray:
    """Flip a hand vector left-to-right.

    WARNING: only for the single-hand alphabet or signs that are truly symmetric.
    Mirroring other signs can change their direction or location, and so their meaning.
    """
    out = np.array(vector63, dtype=np.float64)
    out[..., 0::CHANNELS] *= -1
    return out


def normalize_subset(raw, subset: str, width, height, use_z: bool | None = None) -> np.ndarray:
    """Raw (T, K, 3) points already sliced to a Stage B subset, NaN where missing.

    Hands go to their own wrist frame. Pose and face are centered between the shoulders
    and scaled by shoulder width. Missing groups become zeros.
    """
    layout = {s["name"]: s for s in STAGE_B["subsets"][subset]["segments"]}
    raw = np.array(raw, dtype=np.float64)
    broken_z = np.isfinite(raw[..., :2]).all(axis=-1) & ~np.isfinite(raw[..., 2])
    raw[broken_z, 2] = 0.0
    out = np.zeros_like(raw)

    def block(name):
        return slice(layout[name]["start"], layout[name]["start"] + layout[name]["count"])

    for name in ("leftHand", "rightHand"):
        hand = raw[:, block(name)]
        ok = np.isfinite(hand[..., :2]).all(axis=(1, 2))
        if ok.any():
            values = normalize_hand(hand[ok], width, height, use_z)
            out[np.flatnonzero(ok), block(name)] = values.reshape(-1, LANDMARKS, CHANNELS)

    points = raw * _aspect_axes(width, height)
    if not _use_z(use_z):
        points[..., 2] = 0.0
    pose_indices = [
        i - STAGE_B["sourceLayouts"]["browser553"]["pose"]
        for i in STAGE_B["subsets"][subset]["browser553_to_subset"][block("pose")]
    ]
    shoulders = [
        layout["pose"]["start"] + pose_indices.index(CONFIG["body"][side])
        for side in ("leftShoulder", "rightShoulder")
    ]
    left, right = points[:, shoulders[0]], points[:, shoulders[1]]
    has_body = np.isfinite(left).all(axis=1) & np.isfinite(right).all(axis=1)
    origin = (left + right) / 2
    scale = np.maximum(np.linalg.norm(left - right, axis=1), CONFIG["body"]["minScale"])
    for name in ("pose", "face"):
        values = (points[:, block(name)] - origin[:, None]) / scale[:, None, None]
        ok = has_body & np.isfinite(values).all(axis=(1, 2))
        out[np.flatnonzero(ok), block(name)] = values[ok]
    return out


def _clean(landmarks, count: int) -> np.ndarray:
    """Up to `count` points as floats: missing points are NaN and a broken z is 0."""
    missing = [np.nan] * CHANNELS
    points = np.array([missing if p is None else p for p in landmarks[:count]], np.float64).reshape(-1, CHANNELS)
    points[~np.isfinite(points[:, 2]), 2] = 0.0
    return points


def _assign_slots(hands) -> tuple[list, bool]:
    order = SLOTS["order"]
    hands = [{**h, "landmarks": _clean(h["landmarks"], LANDMARKS)} for h in hands]
    # A hand with any broken point counts as missing, so NaN can never reach a model.
    whole = [h for h in hands if len(h["landmarks"]) == LANDMARKS and np.isfinite(h["landmarks"]).all()]
    score = {id(h): h["score"] if h["score"] is not None and math.isfinite(h["score"]) else 0 for h in whole}
    ranked = sorted(whole, key=lambda h: -score[id(h)])[:2]
    slots: list = [None, None]
    conflict = len(ranked) == 2 and ranked[0]["handedness"] == ranked[1]["handedness"]
    if conflict:
        # Scores jitter between frames; image position does not. See assignSlots() in TS.
        image_left, image_right = sorted(ranked, key=lambda h: h["landmarks"][HAND["wristIndex"]][0])
        slots[order.index("Right")], slots[order.index("Left")] = image_left, image_right
    else:
        for hand in ranked:
            slots[order.index(hand["handedness"])] = hand
    return slots, conflict


def normalize_frame(
    frame: dict,
    primary_hand: str | None = None,
    mirror_to_right_hand: bool | None = None,
    use_z: bool | None = None,
    subset: str | None = None,
) -> dict:
    """One exported frame -> the same values normalizeFrame() returns in TypeScript.

    mirror_to_right_hand (off by default) only affects primary63. See mirror_hand().
    """
    width, height = frame["width"], frame["height"]
    slots, conflict = _assign_slots(frame["hands"])
    empty = np.zeros(LANDMARKS * CHANNELS)
    vectors = [
        empty if h is None else normalize_hand(h["landmarks"], width, height, use_z) for h in slots
    ]
    preferred = SLOTS["order"].index(primary_hand or SLOTS["primaryHand"])
    active = preferred if slots[preferred] is not None else 1 - preferred
    handedness = slots[active]["handedness"] if slots[active] else None
    if mirror_to_right_hand is None:
        mirror_to_right_hand = SLOTS["mirrorToRightHand"]
    mirrored = mirror_to_right_hand and handedness == "Left"
    primary = mirror_hand(vectors[active]) if mirrored else vectors[active]
    flip = CONFIG["stageA"]["mirrorToRightHand"] and handedness == "Left" and not mirrored

    holistic = None
    if frame.get("pose"):
        holistic = normalize_subset(
            _raw_subset(frame, slots, subset or STAGE_B["activeSubset"])[None],
            subset or STAGE_B["activeSubset"], width, height, use_z,
        )[0].ravel()
    return {
        "vector126": np.concatenate(vectors),
        "primary63": primary,
        "stageA63": mirror_hand(primary) if flip else primary,
        "holistic": holistic,
        "slotPresent": [h is not None for h in slots],
        "slotHandedness": [h["handedness"] if h else None for h in slots],
        "slotConflict": conflict,
        "primaryHandedness": handedness,
        "primaryMirrored": mirrored,
    }


def _raw_subset(frame: dict, slots: list, subset: str) -> np.ndarray:
    """Assemble the browser's 553-point layout for one frame, then slice the subset."""
    offsets = STAGE_B["sourceLayouts"]["browser553"]
    full = np.full((offsets["total"], CHANNELS), np.nan)
    groups = {
        "face": frame.get("face"), "pose": frame["pose"],
        "leftHand": slots[0]["landmarks"] if slots[0] else None,
        "rightHand": slots[1]["landmarks"] if slots[1] else None,
    }
    for name, points in groups.items():
        if points is not None and len(points):
            points = _clean(points, GROUP_SIZES[name])
            full[offsets[name]:offsets[name] + len(points)] = points
    return full[STAGE_B["subsets"][subset]["browser553_to_subset"]]


def resample_indices(frame_count: int, length: int) -> list[int]:
    """Evenly spaced frame indices. Must match resampleIndices() in TypeScript."""
    if frame_count < 1 or length < 1:
        return []
    step = 0 if length == 1 else (frame_count - 1) / (length - 1)
    return [math.floor(i * step + 0.5) for i in range(length)]


def load_export(path, allowed_sources=("mediapipe-live",), require_consent: bool = True) -> dict:
    """Load one /record take. By default only consented, real tracking is accepted, so
    synthetic, mixed or outdated files cannot reach training by accident."""
    return check_take(json.loads(Path(path).read_text()), allowed_sources, require_consent)


def check_take(data: dict, allowed_sources=("mediapipe-live",), require_consent=True) -> dict:
    for key in ("schemaVersion", "normalizerVersion"):
        if data.get(key) != CONFIG[key]:
            raise ValueError(f"{key} is {data.get(key)}, need {CONFIG[key]}")
    if data.get("language") not in CONFIG["supportedLanguages"]:
        raise ValueError(f"unknown language {data.get('language')}")
    frames = data.get("frames") or []
    if not frames or len(frames) != data.get("frameCount"):
        raise ValueError("frameCount does not match the frames")
    if any(frame.get("source") != data.get("source") for frame in frames):
        raise ValueError("frames come from mixed sources")
    if data["source"] not in allowed_sources:
        raise ValueError(f"source is {data['source']}, allowed: {', '.join(allowed_sources)}")
    if any(frame.get("hasGlove") or frame.get("glove") for frame in frames):
        raise ValueError("glove data present, but no glove hardware is supported")
    if require_consent and data.get("metadata", {}).get("consentGiven") is not True:
        raise ValueError("no consent recorded")
    return data
