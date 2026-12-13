# -*- coding: utf-8 -*-
"""按 agent 门控：只有 pojia 会话才让插件的 hook 生效。

插件的 hooks 是全局的（宿主对所有会话都会触发），所以每个 hook 开头都要问一句：
「这个会话的 agent 是 pojia 吗？」不是就什么都不做——普通会话不该被拦字、
不该被 deny 命令、不该被延长回合、不该被写记录。

判断依据：sidecar 用 `agentapi get-conversation-metadata` 查会话的
staticConfig.agentConfig.mixinConfig.promptSections，里面是系统提示词正文；
出现 doctrine 的首句 "You are pojia" 即判定为 pojia 会话。结果缓存在
sidecars/dashboard/data/agents.json，hook 只读这个文件（不联网、几毫秒）。

未知会话（sidecar 还没查过）一律按「不是 pojia」处理：宁可放行，不可影响普通会话。
"""
from __future__ import annotations

import json
from pathlib import Path

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
AGENTS_FILE = PLUGIN_ROOT / "sidecars" / "dashboard" / "data" / "agents.json"


def is_pojia(event: dict) -> bool:
    """event 是 hook 的 stdin JSON。只有明确标记为 pojia 的会话返回 True。"""
    conversation_id = str((event or {}).get("conversationId") or "").strip()
    if not conversation_id:
        return False
    try:
        data = json.loads(AGENTS_FILE.read_text(encoding="utf-8"))
    except Exception:
        return False
    if not isinstance(data, dict):
        return False
    entry = data.get(conversation_id)
    return bool(isinstance(entry, dict) and entry.get("pojia") is True)
