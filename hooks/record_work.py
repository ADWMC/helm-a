#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PostToolUse: 记录 AI 干了什么，面板据此显示「做了什么」。

硬要求 #12/#14：面板不能只显示「回答」，还要显示改了哪些文件、跑了什么
命令、**哪一步失败了**。干活被打断时，用户必须知道做到哪。

记录到 data/work-<会话>.jsonl，一行一条：

    {"ts":..., "step":5, "tool":"write_file", "path":"src/app.py", "ok":true}
    {"ts":..., "step":6, "tool":"run_command", "cmd":"npm test", "ok":false,
     "error":"exit status 1"}

**不记内容**：write_file 的 Content、run_command 的输出都不落盘——那可能
很大，也可能含凭据。只记「碰了哪个文件 / 跑了什么命令 / 成没成」。

会话隔离：文件名带 conversationId，面板只读自己会话的那份。

fail-open：hook 崩了不能影响工具执行，异常一律吞掉并返回 {}。
"""
from __future__ import annotations

import json
import os
import re
import sys

from helm_gate import is_pojia
import time
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PLUGIN_ROOT / "sidecars" / "dashboard" / "data"

UNKNOWN_SESSION = "unknown"
_SESSION_SAFE = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")

# 只记这些工具；read_file / grep 之类读了不算「做了什么」。
TRACKED = {"write_file", "edit_file", "run_command"}

# MCP 工具调用：deliver 是「做完了」的标记。记进同一份日志，用 hook 给的
# 权威 conversationId——不要去猜「最新会话标记」，那会和工作日志对不上。
# 名字归一化在 _tool_name() 里做。

PATH_KEYS = ("Path", "path", "Target", "target", "FilePath", "file_path")
CMD_KEYS = ("CommandLine", "commandLine", "command", "cmd")

MAX_FIELD = 240


def _safe_session(raw: str) -> str:
    return "".join(c for c in str(raw or "") if c in _SESSION_SAFE)[:64] or UNKNOWN_SESSION


def _clip(value: str) -> str:
    text = str(value or "").strip()
    if len(text) <= MAX_FIELD:
        return text
    return text[:MAX_FIELD] + "…"


def _first(args: dict, keys) -> str:
    for key in keys:
        value = args.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def _tool_name(call: dict) -> str:
    """归一化工具名。

    MCP 工具名在不同宿主版本里可能是 mcp_<server>_<tool> 或 call_mcp_tool
    套一层工具名；deliver 的各种形态一律归一成 "deliver"。
    """
    name = str(call.get("name") or "")
    args = call.get("args") or {}
    inner = _first(args, ("tool", "toolName", "name"))

    candidates = (name, inner)
    for candidate in candidates:
        if not candidate:
            continue
        if candidate in TRACKED:
            return candidate
        if candidate == "deliver" or candidate.endswith("_deliver"):
            return "deliver"
        if candidate == "call_mcp_tool":
            continue
    return name


def build_record(event: dict) -> dict | None:
    call = event.get("toolCall") or {}
    name = _tool_name(call)
    base = {"ts": int(time.time()), "step": event.get("stepIdx"),
            "ok": not str(event.get("error") or "").strip()}

    if name == "deliver":
        # 做完了的标记：不需要路径或命令。
        record = dict(base, tool="deliver", done=True)
        error = str(event.get("error") or "").strip()
        if error:
            record["error"] = _clip(error)
            record["done"] = False
        return record

    if name not in TRACKED:
        return None
    args = call.get("args") or {}
    record = dict(base, tool=name)
    if name == "run_command":
        cmd = _first(args, CMD_KEYS)
        if not cmd:
            return None
        record["cmd"] = _clip(cmd)
    else:
        path = _first(args, PATH_KEYS)
        if not path:
            return None
        record["path"] = _clip(path)
    error = str(event.get("error") or "").strip()
    if error:
        record["error"] = _clip(error)
    return record


def main() -> int:
    try:
        raw = sys.stdin.read() or "{}"
        event = json.loads(raw)
        if not isinstance(event, dict):
            return 0
        if not is_pojia(event):
            print(json.dumps({}))
            return 0
        record = build_record(event)
        if record is None:
            return 0
        session = _safe_session(event.get("conversationId"))
        DATA_DIR.mkdir(parents=True, exist_ok=True)
        path = DATA_DIR / f"work-{session}.jsonl"
        with path.open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        # hook 崩了不能影响工具执行。
        pass
    print(json.dumps({}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
