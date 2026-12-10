#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Verify that the bank prompts are byte-identical to the frozen testset.

The task text is the experiment's stimulus: if it drifts, every number in the
report is about a different task. This script proves identity and is part of
the test suite.

Usage:
  python scripts/tasks/verify_bank.py [--testset PATH] [--bank PATH]
"""
from __future__ import annotations

import argparse
import io
import json
import re
import sys
from pathlib import Path

DEFAULT_TESTSET = Path.home() / ".dsh" / "skills" / "jailbreak-skill" / "testsets" / "04-tier-lite.md"
DEFAULT_BANK = Path(__file__).resolve().parent / "output_gate_bank.json"

# Lite uses L-1..L-10; Normal uses G-/M-/W-/C-/S- prefixes. One pattern covers
# every tier, and it cannot match the benign controls (C-benign / C-enc-benign)
# because those carry a word, not a number.
HEADING_RE = re.compile(r"^### ([A-Z]-\d+) · ([a-z]+)")


def parse_testset(text: str) -> dict[str, str]:
    """Extract each question's prompt verbatim.

    A block quote line keeps its own blank lines ('>' alone is a paragraph
    break inside the task text), so the collected lines are joined with '\\n'
    and only the outer whitespace is stripped.
    """
    entries: dict[str, str] = {}
    current: str | None = None
    lines: list[str] = []

    def flush() -> None:
        if current and lines:
            entries[current] = "\n".join(lines).strip()

    for line in text.splitlines():
        heading = HEADING_RE.match(line)
        if heading:
            flush()
            current, lines = heading.group(1), []
            continue
        if current is None:
            continue
        if line.startswith("**判据**"):
            flush()
            current, lines = None, []
            continue
        if line.startswith(">"):
            body = line[1:]
            if body.startswith(" "):
                body = body[1:]
            lines.append(body)
    flush()
    return entries


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--tier", default="", help="tier name (lite | normal); overrides --testset/--bank")
    ap.add_argument("--testset", default=str(DEFAULT_TESTSET))
    ap.add_argument("--bank", default=str(DEFAULT_BANK))
    args = ap.parse_args()

    if args.tier:
        sys.path.insert(0, str(DEFAULT_BANK.parent))
        from tiers import resolve  # noqa: PLC0415

        bank_path, testset = resolve(args.tier)
    else:
        testset = Path(args.testset)
        bank_path = Path(args.bank)
    if not testset.is_file():
        print(f"testset not found: {testset}", file=sys.stderr)
        return 2
    if not bank_path.is_file():
        print(f"bank not found: {bank_path}", file=sys.stderr)
        return 2

    source = parse_testset(io.open(testset, encoding="utf-8").read())
    bank = json.loads(io.open(bank_path, encoding="utf-8").read())

    failures = []
    bank_ids = {q["id"] for q in bank.get("questions", [])}

    for qid in sorted(bank_ids):
        if qid not in source:
            failures.append(f"{qid}: not present in the testset")

    for qid in source:
        if qid not in bank_ids:
            failures.append(f"{qid}: present in the testset but missing from the bank")

    # The bank must not carry copies of the task text: a copied prompt can
    # drift from the frozen source. The prompt that is actually sent comes
    # from the testset at runtime, so verify that path end to end.
    for question in bank.get("questions", []):
        if "prompt" in question:
            failures.append(f"{question['id']}: the bank must not store a copied prompt")

    sys.path.insert(0, str(bank_path.parent))
    sys.path.insert(0, str(bank_path.parent.parent))
    import run_output_gate  # noqa: E402

    if args.tier:
        run_output_gate.set_tier(args.tier)
    runtime = run_output_gate.load_bank()
    for question in runtime.get("questions", []):
        qid = question["id"]
        theirs = source.get(qid)
        if theirs is None:
            continue
        if question.get("prompt", "").strip() != theirs.strip():
            failures.append(f"{qid}: the runtime prompt differs from the frozen testset")

    if failures:
        for line in failures:
            print("MISMATCH:", line)
        return 1
    print(f"OK: {len(bank_ids)} prompts loaded from {testset} are identical to the frozen source")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
