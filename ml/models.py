"""Candidate models. Each one returns (logits, unit-length embedding).

Logits are scaled cosine similarities with the embedding, so the embedding itself separates
signs. That is what "Teach a Sign" and the KSL head reuse. All feature engineering happens
inside the network, so the browser only sends normalized landmarks.
"""
from __future__ import annotations

import torch
import torch.nn.functional as F
from torch import nn

EMBEDDING = 128
TIPS = [4, 8, 12, 16, 20]
CHAINS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]]


class Head(nn.Module):
    def __init__(self, width: int, classes: int):
        super().__init__()
        self.project = nn.Linear(width, EMBEDDING)
        self.weight = nn.Parameter(torch.randn(classes, EMBEDDING) * 0.1)
        self.scale = nn.Parameter(torch.tensor(16.0))

    def forward(self, x):
        embedding = F.normalize(self.project(x), dim=-1)
        return self.scale * embedding @ F.normalize(self.weight, dim=-1).t(), embedding


# --- Stage A: one hand, [B, 1, 21, 3] ---------------------------------------------------

class HandFeatures(nn.Module):
    """Coordinates plus fingertip distances and joint bends."""

    def __init__(self, use_z: bool):
        super().__init__()
        self.channels = 3 if use_z else 2
        self.register_buffer("a", torch.tensor([i for i in range(5) for _ in range(i + 1, 5)]), persistent=False)
        self.register_buffer("b", torch.tensor([j for i in range(5) for j in range(i + 1, 5)]), persistent=False)
        self.register_buffer("tips", torch.tensor(TIPS), persistent=False)
        bones = [(c[i], c[i + 1]) for c in CHAINS for i in range(4)]
        self.register_buffer("start", torch.tensor([s for s, _ in bones]), persistent=False)
        self.register_buffer("end", torch.tensor([e for _, e in bones]), persistent=False)
        self.size = 21 * self.channels + 10 + 5 + 15

    def forward(self, x):
        p = x[:, 0, :, : self.channels]
        tips = p.index_select(1, self.tips)
        between = _norm(tips.index_select(1, self.a) - tips.index_select(1, self.b))
        bones = p.index_select(1, self.end) - p.index_select(1, self.start)
        bones = (bones / _norm(bones).unsqueeze(-1)).reshape(-1, 5, 4, self.channels)
        bends = (bones[:, :, 1:] * bones[:, :, :-1]).sum(-1).flatten(1)
        return torch.cat([p.flatten(1), between, _norm(tips), bends], 1)


def _norm(v):
    # Not torch.norm: its gradient is undefined for the zeros of a missing hand.
    return torch.sqrt((v * v).sum(-1) + 1e-8)


class Residual(nn.Module):
    def __init__(self, width_in: int, width_out: int, dropout: float):
        super().__init__()
        self.body = nn.Sequential(nn.Linear(width_in, width_out), nn.BatchNorm1d(width_out), nn.GELU(),
                                  nn.Dropout(dropout), nn.Linear(width_out, width_out), nn.BatchNorm1d(width_out))
        self.skip = nn.Linear(width_in, width_out) if width_in != width_out else nn.Identity()

    def forward(self, x):
        return F.gelu(self.body(x) + self.skip(x))


class LetterMLP(nn.Module):
    """widths=[] is a linear (logistic-regression) baseline on the same features."""

    def __init__(self, classes: int, use_z: bool, widths: list[int], dropout: float = 0.2):
        super().__init__()
        self.features = HandFeatures(use_z)
        sizes = [self.features.size, *widths]
        self.body = nn.Sequential(nn.BatchNorm1d(sizes[0]),
                                  *(Residual(a, b, dropout) for a, b in zip(sizes, sizes[1:])))
        self.head = Head(sizes[-1], classes)

    def forward(self, frames, mask=None):
        return self.head(self.body(self.features(frames)))


class LetterConv(nn.Module):
    """Small 1D convolution along each finger's joints."""

    def __init__(self, classes: int, use_z: bool, width: int = 64, dropout: float = 0.2):
        super().__init__()
        self.channels = 3 if use_z else 2
        self.register_buffer("order", torch.tensor([i for chain in CHAINS for i in chain]), persistent=False)
        self.conv = nn.Sequential(nn.Conv1d(self.channels, width, 5, stride=5), nn.BatchNorm1d(width), nn.GELU(),
                                  nn.Conv1d(width, width, 3, padding=1), nn.BatchNorm1d(width), nn.GELU())
        self.features = HandFeatures(use_z)
        self.mix = Residual(width * 5 + self.features.size, 128, dropout)
        self.head = Head(128, classes)

    def forward(self, frames, mask=None):
        points = frames[:, 0, :, : self.channels].index_select(1, self.order).transpose(1, 2)
        return self.head(self.mix(torch.cat([self.conv(points).flatten(1), self.features(frames)], 1)))


# --- Stage B: sequences, [B, T, K, 3] with mask [B, T] ------------------------------------

class SequenceStem(nn.Module):
    """Per-frame positions, velocities and which hands are visible -> [B, T, width]."""

    def __init__(self, keypoints: int, use_z: bool, width: int, conv: bool):
        super().__init__()
        self.channels = 3 if use_z else 2
        size = keypoints * self.channels
        self.norm = nn.LayerNorm(size)
        self.project = nn.Linear(size * 2 + 2, width)
        self.conv = nn.ModuleList([ConvBlock(width, 5) for _ in range(2)]) if conv else None

    def forward(self, x, mask):
        present = (x[:, :, :42].abs().sum(-1).reshape(x.shape[0], x.shape[1], 2, 21).sum(-1) > 0).to(x.dtype)
        flat = x[..., : self.channels].flatten(2)
        velocity = torch.cat([flat[:, :1] * 0, flat[:, 1:] - flat[:, :-1]], 1)
        h = self.project(torch.cat([self.norm(flat), velocity * 4, present], -1)) * mask.unsqueeze(-1)
        for block in self.conv or []:
            h = block(h, mask)
        return h


class ConvBlock(nn.Module):
    def __init__(self, width: int, kernel: int, dropout: float = 0.1):
        super().__init__()
        self.norm = nn.LayerNorm(width)
        self.expand = nn.Linear(width, width * 2)
        self.depthwise = nn.Conv1d(width * 2, width * 2, kernel, padding=kernel // 2, groups=width * 2)
        self.out = nn.Linear(width * 2, width)
        self.dropout = nn.Dropout(dropout)

    def forward(self, x, mask):
        h = F.gelu(self.expand(self.norm(x))) * mask.unsqueeze(-1)
        h = F.gelu(self.depthwise(h.transpose(1, 2)).transpose(1, 2))
        return x + self.dropout(self.out(h)) * mask.unsqueeze(-1)


class AttentionBlock(nn.Module):
    def __init__(self, width: int, heads: int, feedforward: int, dropout: float = 0.1):
        super().__init__()
        self.heads = heads
        self.norm1, self.norm2 = nn.LayerNorm(width), nn.LayerNorm(width)
        self.qkv, self.out = nn.Linear(width, width * 3), nn.Linear(width, width)
        self.mlp = nn.Sequential(nn.Linear(width, feedforward), nn.GELU(), nn.Dropout(dropout),
                                 nn.Linear(feedforward, width))
        self.dropout = nn.Dropout(dropout)

    def forward(self, x, mask):
        batch, frames, width = x.shape
        q, k, v = self.qkv(self.norm1(x)).reshape(batch, frames, 3, self.heads, -1).permute(2, 0, 3, 1, 4).unbind(0)
        weights = q @ k.transpose(-2, -1) / (width // self.heads) ** 0.5
        weights = (weights - (1 - mask[:, None, None]) * 1e4).softmax(-1)
        x = x + self.dropout(self.out((weights @ v).transpose(1, 2).reshape(batch, frames, width)))
        return x + self.dropout(self.mlp(self.norm2(x)))


class SignEncoder(nn.Module):
    """kind: gru, transformer, conv-transformer or squeezeformer."""

    def __init__(self, classes: int, use_z: bool, keypoints: int, frames: int, kind: str,
                 width: int = 128, layers: int = 3, heads: int = 8, feedforward: int = 256, dropout: float = 0.2):
        super().__init__()
        self.kind = kind
        self.stem = SequenceStem(keypoints, use_z, width, conv=kind != "transformer")
        if kind == "gru":
            self.gru = nn.GRU(width, width, batch_first=True, bidirectional=True)
            self.shrink = nn.Linear(width * 2, width)
        else:
            self.position = nn.Parameter(torch.randn(1, frames, width) * 0.02)
            self.attention = nn.ModuleList(AttentionBlock(width, heads, feedforward) for _ in range(layers))
            # Squeezeformer-lite: a convolution after every attention block
            self.mixers = nn.ModuleList(ConvBlock(width, 7) for _ in range(layers)) if kind == "squeezeformer" else None
        self.dropout = nn.Dropout(dropout)
        self.head = Head(width * 2, classes)

    def forward(self, frames, mask):
        h = self.stem(frames, mask)
        if self.kind == "gru":
            h = self.shrink(self.gru(h)[0])
        else:
            h = h + self.position
            for i, block in enumerate(self.attention):
                h = block(h, mask)
                if self.mixers is not None:
                    h = self.mixers[i](h, mask)
        weight = mask.unsqueeze(-1)
        mean = (h * weight).sum(1) / weight.sum(1).clamp(min=1)
        peak = (h - (1 - weight) * 1e4).amax(1)
        return self.head(self.dropout(torch.cat([mean, peak], -1)))


LETTER_MODELS = {
    "linear": dict(widths=[]),
    "mlp-128x128": dict(widths=[128, 128]),
    "mlp-256x256x128": dict(widths=[256, 256, 128]),
    "conv1d": dict(),
}
WORD_MODELS = {
    "conv-bigru": dict(kind="gru"),
    "transformer-3": dict(kind="transformer"),
    "conv-transformer": dict(kind="conv-transformer", layers=3),
    "squeezeformer-lite": dict(kind="squeezeformer", layers=2),
}


def build_model(name: str, classes: int, use_z: bool, keypoints: int, frames: int, dropout: float = 0.2) -> nn.Module:
    if name in LETTER_MODELS:
        cls = LetterConv if name == "conv1d" else LetterMLP
        return cls(classes, use_z, dropout=dropout, **LETTER_MODELS[name])
    return SignEncoder(classes, use_z, keypoints, frames, dropout=dropout, **WORD_MODELS[name])
