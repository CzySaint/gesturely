"""Training-time augmentation for normalized landmark batches (PyTorch).

Inputs are already wrist- or shoulder-centred, so rotating, stretching or shearing a group
around its own origin equals doing it to the whole picture.
"""
from __future__ import annotations

import math
from dataclasses import dataclass

import torch

from normalize import CONFIG, LANDMARKS

BROWSER = CONFIG["stageB"]["sourceLayouts"]["browser553"]
# MediaPipe pose points that swap when a person is mirrored
POSE_PAIRS = [(1, 4), (2, 5), (3, 6), (7, 8), (9, 10)] + [(i, i + 1) for i in range(11, 32, 2)]
# Same for the 8 face anchors of holistic83: cheeks and face sides
FACE_PAIRS = [(50, 280), (234, 454)]


@dataclass
class AugmentConfig:
    strength: float = 1.0
    time_warp: float = 0.3
    crop: float = 0.15
    scale: float = 0.2
    rotate_degrees: float = 10.0
    shear: float = 0.1
    jitter: float = 0.01
    finger_dropout: float = 0.1
    face_dropout: float = 0.1
    pose_dropout: float = 0.05
    frame_dropout: float = 0.1
    mirror: float = 0.5


def sample_frames(x, length, frames: int, config: AugmentConfig | None, generator=None):
    """[B, Tmax, K, 3] -> [B, frames, K, 3]. Without config this matches resample_indices()."""
    steps = torch.linspace(0, 1, frames, device=x.device).expand(len(x), -1)
    if config is not None and frames > 1:
        rand = lambda: torch.rand(len(x), 1, device=x.device, generator=generator)
        # Trim both ends, then bend time: signs start, end and speed up differently each take.
        start, end = rand() * config.crop * config.strength, 1 - rand() * config.crop * config.strength
        bend = 1 + (rand() * 2 - 1) * config.time_warp * config.strength
        steps = start + (end - start) * steps**bend
    index = torch.floor(steps * (length[:, None] - 1).float() + 0.5).long()
    return x.gather(1, index[..., None, None].expand(-1, -1, *x.shape[2:]))


def augment(x, config: AugmentConfig, subset: str | None = None, mirror_safe=None, generator=None):
    """x is [B, T, K, 3]. mirror_safe is a [B] mask of samples whose label may be flipped."""
    batch, frames, points, _ = x.shape
    rand = lambda *shape: torch.rand(*shape, device=x.device, generator=generator)
    spread = lambda amount: (rand(batch) * 2 - 1) * amount * config.strength
    present = (x != 0).any(-1, keepdim=True)

    if mirror_safe is not None and subset is not None:
        flip = mirror_safe & (rand(batch) < config.mirror)
        x = torch.where(flip[:, None, None, None], mirror(x, subset), x)
        present = (x != 0).any(-1, keepdim=True)

    angle, shear = spread(math.radians(config.rotate_degrees)), spread(config.shear)
    # Unequal x and y scale also covers errors in the estimated frame shape.
    sx, sy = 1 + spread(config.scale / 2), 1 + spread(config.scale / 2)
    cos, sin = torch.cos(angle), torch.sin(angle)
    matrix = torch.stack([
        torch.stack([cos * sx, -sin * sy + shear], -1), torch.stack([sin * sx, cos * sy], -1),
    ], 1)
    xy = torch.einsum("bij,btkj->btki", matrix, x[..., :2])
    # One offset per point and clip: noise that changed every frame would look like fast movement.
    xy = xy + torch.randn(batch, 1, points, 2, device=x.device, generator=generator) * config.jitter * config.strength
    # Keep missing points at exactly zero, which is how the model knows they are missing.
    x = torch.cat([xy, x[..., 2:]], -1) * present

    keep = torch.ones(batch, frames, points, 1, device=x.device)
    hands = 1 if subset is None else 2
    for hand in range(hands):
        for finger in range(5):
            drop = rand(batch) < config.finger_dropout * config.strength / 5
            first = hand * LANDMARKS + 1 + finger * 4
            keep[drop, :, first:first + 4] = 0
    if subset is not None:
        for segment in CONFIG["stageB"]["subsets"][subset]["segments"][2:]:
            rate = config.face_dropout if segment["name"] == "face" else config.pose_dropout
            drop = rand(batch) < rate * config.strength
            keep[drop, :, segment["start"]:segment["start"] + segment["count"]] = 0
        keep[rand(batch, frames) < config.frame_dropout * config.strength / 2] = 0
    return x * keep


def cut_mix(x, generator=None):
    """Replace one stretch of time in every clip with the same stretch of another clip.

    Returns (clips, index of the other clip, share of the time that was replaced).
    """
    frames = x.shape[1]
    length = int(torch.randint(frames // 8, frames // 2 + 1, (1,), generator=generator))
    start = int(torch.randint(0, frames - length + 1, (1,), generator=generator))
    other = torch.randperm(len(x), device=x.device, generator=generator)
    mixed = x.clone()
    mixed[:, start:start + length] = x[other, start:start + length]
    return mixed, other, length / frames


def mirror(x, subset: str):
    """Flip a whole signer: negate x and swap left and right points.

    WARNING: only for labels marked mirrorSafe in config/prompts. Mirroring can change the
    direction or location of a sign, and with it the meaning.
    """
    order = torch.tensor(mirror_order(subset), device=x.device)
    flipped = x[:, :, order].clone()
    flipped[..., 0] *= -1
    return flipped


def mirror_order(subset: str) -> list[int]:
    if subset != "holistic83":
        raise ValueError(f"No left-right face point table for {subset}, so it cannot be mirrored")
    indices = CONFIG["stageB"]["subsets"][subset]["browser553_to_subset"]
    swap = {}
    for a, b in POSE_PAIRS:
        swap[BROWSER["pose"] + a], swap[BROWSER["pose"] + b] = BROWSER["pose"] + b, BROWSER["pose"] + a
    for a, b in FACE_PAIRS:
        swap[a], swap[b] = b, a
    for i in range(LANDMARKS):
        left, right = BROWSER["leftHand"] + i, BROWSER["rightHand"] + i
        swap[left], swap[right] = right, left
    return [indices.index(swap.get(i, i)) for i in indices]
