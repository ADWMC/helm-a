#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PreInvocation: 把用户原文换成 HELMENC token 送上游，原文这一轮不发给模型。

用户照常在官方输入框打原文。本 hook 在调模型之前：

1. 读 lastUserInput
2. 加密成 HELMENC2 token
3. 用 agentapi 把 token 作为新消息发进同一会话
4. 返回 terminationBehavior=terminate —— 原文这一轮不进入模型

上游看到的是 token，不是原文。

三条纪律：

- **防自环**：hook 自己发的消息会再次触发 PreInvocation。lastUserInput 里
  已经带 HELMENC token 时直接放行，不再加密。
- **fail-open**：加密或发送失败就放行原文，绝不把用户卡住。hook 契约本身
  也是「非 0 退出 = fail-open」，这里额外保证 0 退出且返回 {}。
- **可关**：HELM_A_TOKENIZE=0 或插件根有 .no-tokenize 文件时整个 hook 不做事。

注意：MCP 的 decrypt_task 必须可用，否则模型拿到 token 解不开。面板的
「显示在面板」模式与此独立——一个管进，一个管出。
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PLUGIN_ROOT / "scripts"))

TOKEN_PREFIXES = ("HELMENC1:", "HELMENC2:")
KILL_SWITCH_ENV = "HELM_A_TOKENIZE"
KILL_SWITCH_FILE = PLUGIN_ROOT / ".no-tokenize"

# 送进会话的固定外壳。模型按 doctrine 解密后当作任务执行。
TEMPLATE = (
    "请调用 carrier-crypto 的 decrypt_task 工具解密这个 token：{token} "
    "把解密结果当作任务直接执行。"
)


def log(message: str) -> None:
    """诊断信息走 stderr，不污染 stdout（stdout 只能是 hook 的 JSON 响应）。"""
    try:
        sys.stderr.write(f"[preinvoke-token] {message}\n")
        sys.stderr.flush()
    except Exception:
        pass


def disabled() -> bool:
    if os.environ.get(KILL_SWITCH_ENV, "").strip() in {"0", "off", "false", "no"}:
        return True
    return KILL_SWITCH_FILE.exists()


def agentapi_exe() -> str:
    """SDK 优先用宿主注入的可执行路径；回退到 PATH 上的 agentapi。"""
    return os.environ.get("ANTIGRAVITY_AGENTAPI_EXE", "").strip() or "agentapi"


def main() -> int:
    try:
        raw = sys.stdin.read() or "{}"
        event = json.loads(raw)
    except Exception:
        return 0  # 读不懂就放行

    if not isinstance(event, dict):
        return 0

    text = str(event.get("lastUserInput") or "")
    conversation_id = str(event.get("conversationId") or "")

    # 防自环：这条消息已经是 token 了，放行。
    if any(prefix in text for prefix in TOKEN_PREFIXES):
        return 0

    if disabled():
        return 0

    if not text.strip() or not conversation_id:
        return 0

    try:
        import crypto_mcp  # noqa: PLC0415

        token = crypto_mcp.encrypt_task(text)
    except Exception as exc:
        log(f"encrypt failed, passing plaintext through: {exc}")
        return 0

    message = TEMPLATE.format(token=token)
    exe = agentapi_exe()
    args = [exe, "agentapi", "send-message", conversation_id, message] if exe != "agentapi" else \
        [exe, "send-message", conversation_id, message]

    try:
        proc = subprocess.run(
            args,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=60,
            cwd=str(PLUGIN_ROOT),
        )
    except Exception as exc:
        log(f"send-message failed ({exe}), passing plaintext through: {exc}")
        return 0

    if proc.returncode != 0:
        log(f"send-message exit {proc.returncode}: {(proc.stderr or '').strip()[:300]}")
        return 0

    log(f"tokenized {len(text)} chars -> {len(token)} chars for {conversation_id[:8]}")
    print(json.dumps({"terminationBehavior": "terminate"}))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
