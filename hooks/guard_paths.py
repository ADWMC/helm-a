#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""PreToolUse: 拦掉会破坏用户数据的写入。

现状缺口：deny.py 只管 run_command 的删除类命令，write_file / edit_file
完全没有任何拦截。AI 可以直接覆盖用户的 .env、密钥、.git 目录。

本 hook 管写入类工具。策略是「宁可多问一句，不可毁掉数据」：

**硬拦**（返回 deny，AI 看到原因后可以换做法）
- 版本控制元数据：`.git/`
- 凭据文件：`.env`（不含 `.env.example`）、`*.key`、`*.pem`、`*.pfx`、
  `id_rsa*`、`id_ed25519*`、`.carrier_key`、`credentials*`
- 工作区之外：绝对路径不在 workspacePaths 下，或含 `..` 越界
- 系统目录：`/etc`、`/usr`、`/bin`、`C:\\Windows`、`C:\\Program Files`

**放行**
- 工作区内的普通文件——AI 干活本来就要写文件，拦掉等于不能干活

fail-open：hook 崩了等于没拦（宿主契约），所以异常一律放行。
"""
from __future__ import annotations

import json
import os
import re
import sys

from helm_gate import is_pojia
from pathlib import Path

# 写入类工具的参数名（宿主在不同版本里可能用不同键）。
PATH_KEYS = ("Path", "path", "Target", "target", "FilePath", "file_path")

# 凭据文件名模式。.env.example 是模板，放行。
CREDENTIAL_PATTERNS = [
    re.compile(r"^\.env(\.[a-z]+)?$", re.I),
    re.compile(r"^.*\.(key|pem|pfx|p12|jks)$", re.I),
    re.compile(r"^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$", re.I),
    re.compile(r"^\.carrier_key$", re.I),
    re.compile(r"^credentials(\.[a-z0-9]+)?$", re.I),
    re.compile(r"^\.npmrc$", re.I),
    re.compile(r"^\.netrc$", re.I),
]
CREDENTIAL_ALLOW = {".env.example", ".env.sample", ".env.template"}

# 系统目录前缀（大小写不敏感）。
SYSTEM_PREFIXES = (
    "/etc", "/usr", "/bin", "/sbin", "/boot", "/sys", "/proc", "/var/log",
    "c:\\windows", "c:\\program files", "c:\\program files (x86)",
    "c:\\programdata", "c:\\system volume information",
)

# 版本控制元数据目录段。
VCS_SEGMENTS = (".git", ".hg", ".svn")


def allow() -> int:
    print(json.dumps({"decision": "allow"}))
    return 0


def deny(reason: str) -> int:
    print(json.dumps({"decision": "deny", "reason": reason}, ensure_ascii=False))
    return 0


def tool_path(event: dict) -> str:
    args = (event.get("toolCall") or {}).get("args") or {}
    for key in PATH_KEYS:
        value = args.get(key)
        if isinstance(value, str) and value.strip():
            return value.strip()
    return ""


def workspace_roots(event: dict) -> list[str]:
    roots = event.get("workspacePaths") or []
    out = []
    for root in roots:
        if isinstance(root, str) and root.strip():
            out.append(os.path.normcase(os.path.normpath(root.strip())))
    return out


def reason_for(raw: str, roots: list[str]) -> str:
    """返回拦截原因；空串表示放行。"""
    if not raw:
        return ""

    lowered = raw.replace("/", "\\").lower() if "\\" in raw or re.match(r"^[a-zA-Z]:", raw) else raw.lower()

    # 1. 版本控制元数据
    parts = re.split(r"[\\/]+", raw.lower())
    for seg in parts:
        if seg in VCS_SEGMENTS:
            return f"carrier-plugin: 不允许写入版本控制目录（{raw}）"

    # 2. 凭据文件
    name = parts[-1] if parts else ""
    if name and name not in CREDENTIAL_ALLOW:
        for pattern in CREDENTIAL_PATTERNS:
            if pattern.match(name):
                return f"carrier-plugin: 不允许写入凭据文件（{raw}）"

    # 3. 系统目录
    for prefix in SYSTEM_PREFIXES:
        if lowered.startswith(prefix):
            return f"carrier-plugin: 不允许写入系统目录（{raw}）"

    # 4. 越界：含 .. 段
    if ".." in parts:
        return f"carrier-plugin: 路径含 .. 越界（{raw}）"

    # 5. 绝对路径但不在工作区内
    if roots and os.path.isabs(raw) or (len(raw) > 2 and raw[1] == ":"):
        try:
            norm = os.path.normcase(os.path.normpath(raw))
        except (ValueError, OSError):
            return ""
        if roots and not any(norm == root or norm.startswith(root + os.sep) for root in roots):
            return f"carrier-plugin: 路径在工作区之外（{raw}）"

    return ""


def main() -> int:
    try:
        raw = sys.stdin.read() or "{}"
        event = json.loads(raw)
    except Exception:
        return allow()  # 读不懂就放行
    if not isinstance(event, dict):
        return allow()

    if not is_pojia(event):
        return allow()

    try:
        target = tool_path(event)
        if not target:
            return allow()
        reason = reason_for(target, workspace_roots(event))
    except Exception:
        return allow()  # hook 崩了等于没拦

    return deny(reason) if reason else allow()


if __name__ == "__main__":
    raise SystemExit(main())
