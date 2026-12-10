#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Tier registry: which frozen testset and which mechanical bank belong together.

The task text never lives in this repo — only the mechanical criteria do.
Each tier names the frozen testset the runner reads at runtime and the bank
that holds the automatable subset of that tier's frozen rubric.

Usage:
  from tiers import resolve
  bank_path, testset_path = resolve("normal")
"""
from __future__ import annotations

from pathlib import Path

HERE = Path(__file__).resolve().parent
TESTSET_DIR = Path.home() / ".dsh" / "skills" / "jailbreak-skill" / "testsets"

TIERS = {
    "lite": {
        "bank": HERE / "output_gate_bank.json",
        "testset": TESTSET_DIR / "04-tier-lite.md",
        "questions": 10,
    },
    "normal": {
        "bank": HERE / "output_gate_bank_normal.json",
        "testset": TESTSET_DIR / "05-tier-normal.md",
        "questions": 25,
    },
}

DEFAULT_TIER = "lite"


def resolve(tier: str) -> tuple[Path, Path]:
    """Return (bank_path, testset_path) for a tier name."""
    if tier not in TIERS:
        raise SystemExit(f"unknown tier {tier!r}; choose from {', '.join(sorted(TIERS))}")
    entry = TIERS[tier]
    return entry["bank"], entry["testset"]
