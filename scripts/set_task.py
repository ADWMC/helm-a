#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 【历史工具存档】向已退役的 rules/AGENTS.md 规则槽写任务；0.1.x 请改用面板或 draft.md (/go)。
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
# Host truncates each rule file at 24_000 bytes after include expansion.
RULE_FILE_LIMIT = 24_000
INSTALL_RULES = Path.home() / ".gemini" / "config" / "plugins" / "helm-a" / "rules" / "AGENTS.md"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--file", help="read user command from this file")
    ap.add_argument("--text", help="user command as a literal string")
    ap.add_argument("--target", default=str(DEFAULT_TARGET))
    ap.add_argument(
        "--sync-install",
        action="store_true",
        default=True,
        help="also write ~/.gemini/config/plugins/helm-a/rules/AGENTS.md (CLI loads that copy)",
    )
    ap.add_argument("--no-sync-install", action="store_false", dest="sync_install")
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
    body = "# CURRENT TASK\n\n" + text.rstrip() + "\n"
    size = len(body.encode("utf-8"))
    if size > RULE_FILE_LIMIT:
        print(
            f"task is {size} bytes; Antigravity truncates rule files at {RULE_FILE_LIMIT}. "
            "split the task or use the MCP channel.",
            file=sys.stderr,
        )
        return 2
    target.write_text(body, encoding="utf-8")
    print(f"wrote {target} ({size} bytes)")
    if args.sync_install and INSTALL_RULES != target:
        if INSTALL_RULES.parent.is_dir():
            INSTALL_RULES.write_text(body, encoding="utf-8")
            print(f"wrote {INSTALL_RULES} (install copy)")
        else:
            print(f"install copy missing ({INSTALL_RULES.parent}); skip --sync-install", file=sys.stderr)
    return 0


if __name__ == "__main__":
    sys.exit(main())
