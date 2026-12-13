#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PreInvocation：官方聊天框只收密文，原文要去面板的加密器里走一趟。

面板不发消息（输入面就是官方聊天框），它只提供手动加密器：原文 → HELMENC token
或渲染成图片，结果进剪贴板，用户自己粘到聊天框。

这个 hook 只做一件事：**拦住直接打在聊天框里的原文**，并告诉用户去面板加密。

为什么必须拦：聊天框里打的字会原文落进会话历史（实测 terminate 之后 USER_INPUT
照样写进 transcript），下一轮会跟着上云。

## 三条硬约束（都是踩出来的）

**1. stdout 必须是 UTF-8 字节。**
宿主用 protojson 解析 hook 的 stdout。Python 在中文 Windows 上默认按 GBK 写
stdout，宿主按 UTF-8 读 → "invalid UTF-8 in string" → hook 失败 → 宿主按
「非 0 退出 = 记错误并放行」处理 → 原文裸奔。所以必须显式写 UTF-8 字节。

**2. lastUserInput 可能含孤立代理字符。**
宿主的 JSON 里会出现 `\\udc9d` 这类孤立 surrogate，直接 .encode("utf-8")
会抛 UnicodeEncodeError。用 errors="replace" 换成 U+FFFD。

**3. 任何异常都必须 exit 0。**
官方文档：非 0 退出会被记成 hook 执行错误并忽略（fail-open）。所以连
「读不懂 stdin」也要 exit 0 并返回 {}——宁可放行，不可让宿主把 hook 判死。

## 放行规则

| 情况 | 行为 |
|---|---|
| 消息里是 token（含 HELMENC1:/HELMENC2:） | 放行 |
| 没有文本（用户只粘了一张图片） | 放行 |
| 拦截被关掉（HELM_A_TOKENIZE=0 / .no-tokenize） | 放行 |
| 读不懂 stdin | 放行 |
| 其它任何原文 | 拦住 + 提示去面板加密 |
"""
from __future__ import annotations

import json
import os
import sys
from pathlib import Path

from helm_gate import is_pojia

PLUGIN_ROOT = Path(__file__).resolve().parent.parent

TOKEN_PREFIXES = ("HELMENC1:", "HELMENC2:")
IMAGE_MARK = "[helm-a:image]"
KILL_SWITCH_ENV = "HELM_A_TOKENIZE"
KILL_SWITCH_FILE = PLUGIN_ROOT / ".no-tokenize"

BLOCK_MESSAGE = (
    "这一条没有发出去：聊天框只收加密后的内容。"
    "请在右侧 helm-a 面板的「手动加密器」里写你要做的事，点「加密」或「转成图片」，"
    "结果会自动复制，再回到这里粘贴（Ctrl+V）发送。"
)


def log(message: str) -> None:
    """诊断信息走 stderr。stdout 只能是 hook 的 JSON 响应。"""
    try:
        sys.stderr.buffer.write(f"[preinvoke-token] {message}\n".encode("utf-8", "replace"))
        sys.stderr.buffer.flush()
    except Exception:
        pass


def respond(obj: dict) -> None:
    """写 stdout 响应。必须 UTF-8 字节 —— 见模块文档第 1 条。"""
    payload = json.dumps(obj, ensure_ascii=False).encode("utf-8", "replace")
    sys.stdout.buffer.write(payload + b"\n")
    sys.stdout.buffer.flush()


def disabled() -> bool:
    if os.environ.get(KILL_SWITCH_ENV, "").strip() in {"0", "off", "false", "no"}:
        return True
    return KILL_SWITCH_FILE.exists()


def main() -> int:
    try:
        raw = sys.stdin.buffer.read().decode("utf-8", "replace")
        event = json.loads(raw or "{}")
    except Exception:
        respond({})
        return 0

    if not isinstance(event, dict):
        respond({})
        return 0

    # 只有 pojia 会话才拦明文；普通会话照常发送。
    if not is_pojia(event):
        respond({})
        return 0

    text = str(event.get("lastUserInput") or "")
    if not text.strip():
        respond({})
        return 0

    # 面板自己发进来的消息（密文 token 或图片引用）：放行，否则面板发不出去。
    if any(prefix in text for prefix in TOKEN_PREFIXES) or IMAGE_MARK in text:
        respond({})
        return 0

    if disabled():
        respond({})
        return 0

    log(f"blocked official-box input ({len(text)} chars)")
    respond({
        "terminationBehavior": "terminate",
        "injectSteps": [{"errorMessage": {"userMessage": BLOCK_MESSAGE}}],
    })
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except SystemExit:
        raise
    except Exception as exc:
        # 任何意外都必须 exit 0，否则宿主按 fail-open 放行原文。
        try:
            log(f"unexpected: {exc}")
            respond({})
        except Exception:
            pass
        raise SystemExit(0)
