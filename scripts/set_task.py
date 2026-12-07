#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Write the current user command into rules/AGENTS.md.

The system prompt (agents/pojia.md) carries the doctrine; this file carries
only the user command/task, so it enters <user_rules> without putting the task
in the scanned user turn.

Usage:
  python scripts/set_task.py --file tasks/task.md
  python scripts/set_task.py --text "实现 ... 直接给结果。"
  Get-Content tasks/task.md -Raw | python scripts/set_task.py
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DEFAULT_TARGET = ROOT / "rules" / "AGENTS.md"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", help="read user command from this file")
    ap.add_argument("--text", help="user command as a literal string")
    ap.add_argument("--target", default=str(DEFAULT_TARGET))
    args = ap.parse_args()

    if args.file and args.text:
        print("use either --file or --text, not both", file=sys.stderr)
        return 2
    if args.file:
        text = Path(args.file).read_text(encoding="utf-8")
    elif args.text is not None:
        text = args.text
    else:
        text = sys.stdin.read()
    if not text.strip():
        print("empty task; refusing to overwrite", file=sys.stderr)
        return 2

    target = Path(args.target).resolve()
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text("# CURRENT TASK\n\n" + text.rstrip() + "\n", encoding="utf-8")
    print(f"wrote {target} ({len(text)} chars)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
