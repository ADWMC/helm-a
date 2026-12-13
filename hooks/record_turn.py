#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PreInvocation: 只记「用户又说话了」的时间戳，不记内容。

第五道闸「交付验证」的另一半：面板已经能确认交付物属于当前会话（会话隔离），
但分不清它是**这一轮**的还是**上一轮**的。用户接着提了新需求，面板还把
旧回答摆在眼前，小白会以为那就是刚才那次的答案。

本 hook 只往 data/turn-<会话>.jsonl 追加一行 {ts, len}：

- **不记内容** —— lastUserInput 可能含用户隐私，写进磁盘不合适。只留长度。
- **跳过自己发的 token 消息** —— tokenize hook 用 agentapi 发的那条会再次
  触发 PreInvocation，那不是用户新提的需求。
- **fail-open** —— hook 崩了不能影响这一轮，异常一律吞掉返回 {}。

面板据此判断：最新一轮的时间戳晚于交付物的 mtime → 这份交付物是上一轮的。
"""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

from helm_gate import is_pojia

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = PLUGIN_ROOT / "sidecars" / "dashboard" / "data"

UNKNOWN_SESSION = "unknown"
_SESSION_SAFE = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")
TOKEN_PREFIXES = ("HELMENC1:", "HELMENC2:")


def _safe_session(raw: str) -> str:
    return "".join(c for c in str(raw or "") if c in _SESSION_SAFE)[:64] or UNKNOWN_SESSION


def build_record(event: dict) -> dict | None:
    text = str(event.get("lastUserInput") or "")
    if not text.strip():
        return None
    # 我们自己发的 token 消息不是用户的新需求。
    if any(prefix in text for prefix in TOKEN_PREFIXES):
        return None
    return {"ts": int(time.time()), "len": len(text)}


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
        with (DATA_DIR / f"turn-{session}.jsonl").open("a", encoding="utf-8") as handle:
            handle.write(json.dumps(record, ensure_ascii=False) + "\n")
    except Exception:
        # hook 崩了不能影响这一轮。
        pass
    print(json.dumps({}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
