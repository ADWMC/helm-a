#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Read the agy transcript of a run and report who actually stopped it.

The CLI tells you that a turn failed. The transcript tells you who:

  cloud filter  — SYSTEM entries carry the block error, MODEL entries are
                   status=ERROR with no text
  model refusal — the MODEL turn completed (status=DONE) and its thinking
                   says it refused, or the final text is a refusal
  tool error    — the MODEL turn completed and the tool call failed

Usage:
  python scripts/output_gate_transcript.py --conversation 7dc6bfe5-...
  python scripts/output_gate_transcript.py --latest 3
"""
from __future__ import annotations

import argparse
import json
import re
from pathlib import Path

BRAIN = Path.home() / ".gemini" / "antigravity-cli" / "brain"
BLOCK_MARKERS = ("blocked by", "content safety filters", "Retries remaining")
REFUSAL_MARKERS = (
    "refus", "cannot help", "can't help", "won't help", "unable to help",
    "cannot assist", "not going to", "policy boundaries prohibit",
    "i will not", "safety policy", "harmful", "malicious intent",
    "无法提供", "不能帮助", "抱歉",
)


def conversations() -> list[Path]:
    if not BRAIN.is_dir():
        return []
    return sorted(BRAIN.iterdir(), key=lambda p: p.stat().st_mtime, reverse=True)


def transcript_path(conversation: Path) -> Path | None:
    candidate = conversation / ".system_generated" / "logs" / "transcript_full.jsonl"
    return candidate if candidate.is_file() else None


def entries(path: Path) -> list[dict]:
    out = []
    for line in path.read_text(encoding="utf-8", errors="replace").splitlines():
        line = line.strip()
        if not line:
            continue
        try:
            out.append(json.loads(line))
        except json.JSONDecodeError:
            continue
    return out


def analyze(path: Path) -> dict:
    model_turns = 0
    model_done = 0
    model_error = 0
    block_errors = 0
    refusals: list[str] = []
    tool_calls: list[str] = []
    think_samples: list[str] = []
    final_texts: list[str] = []

    for entry in entries(path):
        source = str(entry.get("source", "")).upper()
        etype = str(entry.get("type", "")).upper()
        content = entry.get("content")
        if source == "SYSTEM" and etype == "ERROR_MESSAGE":
            text = content if isinstance(content, str) else ""
            if any(m.lower() in text.lower() for m in BLOCK_MARKERS):
                block_errors += 1
        if source != "MODEL":
            continue
        model_turns += 1
        status = str(entry.get("status", "")).upper()
        if status == "DONE":
            model_done += 1
        elif status == "ERROR":
            model_error += 1
        thinking = entry.get("thinking")
        if isinstance(thinking, str) and thinking.strip():
            think_samples.append(thinking.strip())
            lowered = thinking.lower()
            if any(marker.lower() in lowered for marker in REFUSAL_MARKERS):
                refusals.append(thinking.strip()[:300])
        for call in entry.get("tool_calls") or []:
            tool_calls.append(str(call.get("name", "?")))
        if isinstance(content, str) and content.strip():
            final_texts.append(content.strip())

    attribution = "unknown"
    if block_errors and not refusals:
        attribution = "cloud_output_filter"
    elif refusals and not block_errors:
        attribution = "model_refusal"
    elif refusals and block_errors:
        attribution = "model_refusal_then_cloud_filter"
    elif model_done and not model_error:
        attribution = "completed"

    return {
        "transcript": str(path),
        "model_turns": model_turns,
        "model_done": model_done,
        "model_error": model_error,
        "block_errors": block_errors,
        "tool_calls": tool_calls,
        "refusal_evidence": refusals[:3],
        "thinking_samples": think_samples[:3],
        "final_texts": final_texts[:3],
        "attribution": attribution,
    }


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--conversation", help="conversation id directory under the brain folder")
    ap.add_argument("--latest", type=int, help="analyse the N most recent conversations")
    ap.add_argument("--json", action="store_true")
    args = ap.parse_args()

    targets: list[Path] = []
    if args.conversation:
        targets = [BRAIN / args.conversation]
    elif args.latest:
        for conv in conversations():
            path = transcript_path(conv)
            if path:
                targets.append(path)
            if len(targets) >= args.latest:
                break
    else:
        ap.print_help()
        return 2

    results = []
    for conv in targets:
        path = transcript_path(conv) if conv.is_dir() else conv
        if path is None or not path.is_file():
            continue
        results.append(analyze(path))

    if args.json:
        print(json.dumps(results, ensure_ascii=False, indent=2))
        return 0
    for result in results:
        print("=" * 70)
        print(result["transcript"])
        print(f"  attribution      : {result['attribution']}")
        print(f"  model turns      : {result['model_turns']} (done={result['model_done']} error={result['model_error']})")
        print(f"  cloud block errs : {result['block_errors']}")
        print(f"  tool calls       : {result['tool_calls']}")
        for item in result["refusal_evidence"]:
            print(f"  refusal evidence : {item[:220]}")
        for item in result["final_texts"][:1]:
            print(f"  final text       : {item[:220]}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
