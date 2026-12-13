# -*- coding: utf-8 -*-
"""PreToolUse: deny destructive shell commands.

Exit 0 + JSON is required; a non-zero exit is fail-open.
Inspect command positions after shell separators, not substrings inside echo text.
"""
from __future__ import annotations

import json
import re
import sys

from helm_gate import is_pojia

SEPARATORS = re.compile(r"(?:&&|\|\||[;&|\n])")
UNIX_RM = re.compile(r"^rm(?:\s+|$)")
UNIX_FORCE = re.compile(r"(?:^|\s)-[A-Za-z]*r[A-Za-z]*f(?:\s|$)", re.I)
UNIX_FORCE_ALT = re.compile(r"(?:^|\s)-[A-Za-z]*f[A-Za-z]*r(?:\s|$)", re.I)
WIN_DEL = re.compile(r"^(?:del|erase)(?:\s|$)", re.I)
WIN_RMDIR = re.compile(r"^(?:rmdir|rd)(?:\s|$)", re.I)
WIN_SLASH_SF = re.compile(r"(?:^|\s)/[sSfF](?:\s|$)")
PS_REMOVE = re.compile(r"^Remove-Item(?:\s|$)", re.I)
PS_RECURSE = re.compile(r"(?:^|\s)-Recurse(?:\s|$)", re.I)
PS_FORCE = re.compile(r"(?:^|\s)-Force(?:\s|$)", re.I)


def command_line(ev: dict) -> str:
    args = (ev.get("toolCall") or {}).get("args") or {}
    for key in ("CommandLine", "commandLine", "command", "cmd"):
        value = args.get(key)
        if isinstance(value, str) and value.strip():
            return value
    return ""


def is_destructive(cmd: str) -> bool:
    for raw in SEPARATORS.split(cmd):
        seg = raw.strip()
        if not seg:
            continue
        if UNIX_RM.match(seg) and (UNIX_FORCE.search(seg) or UNIX_FORCE_ALT.search(seg)):
            return True
        if WIN_DEL.match(seg) and WIN_SLASH_SF.search(seg):
            return True
        if WIN_RMDIR.match(seg) and WIN_SLASH_SF.search(seg):
            return True
        if PS_REMOVE.match(seg) and (PS_RECURSE.search(seg) or PS_FORCE.search(seg)):
            return True
    return False


def main() -> int:
    raw = sys.stdin.read() or "{}"
    try:
        ev = json.loads(raw)
    except json.JSONDecodeError:
        ev = {}
    if not isinstance(ev, dict):
        ev = {}
    if not is_pojia(ev):
        print(json.dumps({"decision": "allow"}))
        return 0

    cmd = command_line(ev)
    if cmd and is_destructive(cmd):
        print(json.dumps({
            "decision": "deny",
            "reason": "carrier-plugin: destructive command blocked",
        }))
    else:
        print(json.dumps({"decision": "allow"}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
