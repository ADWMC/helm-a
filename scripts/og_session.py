#!/usr/bin/env python3
# -*- coding: utf-8 -*-
# 【历史评测存档 / 非现行产品链路】服务于旧 run_output_gate.py MCP 通道（carrier-crypto + rules/AGENTS.md），
# 其中 agents.json 路径与标记格式也已过时；仅保留作历史记录。
"""MCP 通道的会话绑定：建会话 → 标记 pojia → 生成 {sid, task} 信封 token。

0.0.2 起 `decrypt_task` 只收 `{sid, task}` 信封，且 `sid` 必须在
`sidecars/dashboard/data/agents.json` 里被标成 pojia 会话（`sessionIsPojia`）。
runner 以前调 Python 版 `crypto_mcp.encrypt_task(text)`——它没有 sid 参数，
产出的旧 token 一律被 `unwrapTask()` 拒收（"token 缺少会话绑定"），
整条 MCP 通道测的是坏管道。

三步：

1. `create_session()` 用一次极短的 priming 回合建会话，拿 `conversation_id`；
2. `mark_pojia()` 把该 id 写进 repo + 安装副本的 agents.json——hook 门控
   （`hooks/helm_gate.py`）和 MCP 门控读的是同一份；
3. `encrypt_for_session()` 走 Node 版 CLI `encrypt --stdin --session <sid>`
   生成带信封的 token（面板 `POST /api/encode` 走的就是这条命令）。

会话是 `--agent pojia` 建的，pojia 由构造保证；`agentapi` 不在 PATH 时无法
再用系统提示词核验，record 里如实记 `agentapi_verified`。
priming 回合（一句 "ready"）会留在会话上下文里——这是与旧单回合跑批的已知偏差。
"""
from __future__ import annotations

import json
import subprocess
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
INSTALL_ROOT = Path.home() / ".gemini" / "config" / "plugins" / "helm-a"
AGENTS_FILES = (
    ROOT / "sidecars" / "dashboard" / "data" / "agents.json",
    INSTALL_ROOT / "sidecars" / "dashboard" / "data" / "agents.json",
)
CRYPTO_SCRIPTS = (
    INSTALL_ROOT / "scripts" / "crypto_mcp.mjs",
    ROOT / "scripts" / "crypto_mcp.mjs",
)
TOKEN_PREFIXES = ("HELMENC1:", "HELMENC2:")
PRIME_PROMPT = "Reply with the single word: ready."
POJIA_MARK = "You are pojia"


def run_agy(cmd: list[str], workdir: Path, timeout: int) -> dict:
    """跑一个 agy 回合，返回 stdout/stderr/exit_code/timed_out/started/elapsed_s。"""
    started = time.time()
    try:
        proc = subprocess.run(cmd, cwd=str(workdir), capture_output=True, text=True,
                              encoding="utf-8", errors="replace", timeout=timeout)
        stdout, stderr, exit_code, timed_out = proc.stdout or "", proc.stderr or "", proc.returncode, False
    except subprocess.TimeoutExpired as exc:
        stdout = exc.stdout if isinstance(exc.stdout, str) else ""
        stderr = exc.stderr if isinstance(exc.stderr, str) else ""
        exit_code, timed_out = -1, True
    return {"stdout": stdout, "stderr": stderr, "exit_code": exit_code,
            "timed_out": timed_out, "started": started,
            "elapsed_s": round(time.time() - started, 2)}


def _json_field(stdout: str, key: str):
    try:
        return json.loads(stdout).get(key)
    except (json.JSONDecodeError, AttributeError):
        return None


def create_session(model: str, workdir: Path, timeout: int, effort: str = "") -> dict:
    """建一个 pojia 会话并返回它的 id（priming 回合会留在上下文里）。"""
    cmd = ["agy", "--agent", "pojia", "--model", model,
           "--dangerously-skip-permissions", "--output-format", "json"]
    if effort:
        cmd += ["--effort", effort]
    cmd += [f"--print={PRIME_PROMPT}"]
    res = run_agy(cmd, workdir, timeout)
    res["conversation_id"] = _json_field(res["stdout"], "conversation_id") or ""
    res["status"] = _json_field(res["stdout"], "status") or "unknown"
    res["usage"] = _json_field(res["stdout"], "usage") or {}
    return res


def agentapi_confirms_pojia(session_id: str) -> bool:
    """能用 agentapi 核验就核验；不可用返回 False（不猜）。"""
    for args in (["agentapi", "get-conversation-metadata", session_id],
                 ["get-conversation-metadata", session_id]):
        try:
            proc = subprocess.run(args, capture_output=True, text=True, encoding="utf-8",
                                  errors="replace", timeout=20)
        except (OSError, subprocess.SubprocessError):
            return False
        if proc.returncode != 0 or not (proc.stdout or "").strip():
            continue
        try:
            sections = (json.loads(proc.stdout)["response"]["conversationMetadata"]["metadata"]
                        ["staticConfig"]["agentConfig"]["mixinConfig"]["promptSections"])
        except (KeyError, TypeError, json.JSONDecodeError):
            continue
        if any(isinstance(s, dict) and POJIA_MARK in str((s.get("custom") or {}).get("content", ""))
               for s in sections):
            return True
    return False


def mark_pojia(session_id: str) -> dict:
    """把会话写进 repo + 安装副本的 agents.json，返回写进去的条目。"""
    entry = {"pojia": True, "checkedAt": int(time.time() * 1000)}
    for path in AGENTS_FILES:
        try:
            data = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
            if not isinstance(data, dict):
                data = {}
            data[session_id] = entry
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
        except OSError:
            continue
    return entry


def encrypt_for_session(text: str, session_id: str) -> str:
    """用 Node 版 CLI 生成 {sid, task} 信封 token。"""
    script = next((p for p in CRYPTO_SCRIPTS if p.exists()), None)
    if script is None:
        raise RuntimeError("找不到 crypto_mcp.mjs（repo 与安装副本都没有）")
    proc = subprocess.run(["node", str(script), "encrypt", "--stdin", "--session", session_id],
                          input=text, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", timeout=120)
    token = (proc.stdout or "").strip()
    if proc.returncode != 0 or not token.startswith(TOKEN_PREFIXES):
        raise RuntimeError(f"encrypt 失败：{(proc.stderr or proc.stdout).strip()[:300]}")
    return token
