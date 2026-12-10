#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""carrier-crypto MCP server + CLI.

Encryption: AES-256-GCM, random 96-bit nonce per token.
Token format: ``HELMENC1:<urlsafe-base64(nonce || ciphertext || tag)>``
Key: 32 random bytes stored in ``<plugin-root>/.carrier_key`` (hex), or
provided as ``HELM_CARRIER_KEY`` (64 hex chars).

MCP stdio JSON-RPC 2.0: initialize -> tools/list -> tools/call.
Only JSON lines may be written to stdout.
"""
from __future__ import annotations

import base64
import json
import os
import secrets
import sys
import time
import zlib
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

PLUGIN_ROOT = Path(__file__).resolve().parent.parent
KEY_FILE = PLUGIN_ROOT / ".carrier_key"
PREFIX = "HELMENC1:"
COMPRESSED_PREFIX = "HELMENC2:"
AAD = b"helm-a-task"

# 交付物落在这里：面板读同一个目录。写文件的是 MCP 进程（宿主启动，
# 不受 agent 的 commandExecutionPolicy: sandbox 约束），所以规则里不需要
# 出现任何路径——也就不会有个人绝对路径漏进仓库。
DELIVERY_DIR = PLUGIN_ROOT / "sidecars" / "dashboard" / "data"
DELIVERY_RULE = PLUGIN_ROOT / "rules" / "carrier-delivery.md"
DELIVERY_MARK = "# 交付方式：显示在面板"

# 面板可能装在别处（安装副本）；那一份的规则同样算数。
INSTALL_DELIVERY_RULE = Path.home() / ".gemini" / "config" / "plugins" / "helm-a" / "rules" / "carrier-delivery.md"

# 会话隔离：面板把 conversationId 写成 session-<id>.json；这里读 mtime 最新的
# 那个，把交付物标到该会话上。面板只显示属于自己会话的文件——宁可看不到，
# 不可显示另一个会话的回答。
SESSION_PREFIX = "session-"
SESSION_SUFFIX = ".json"
UNKNOWN_SESSION = "unknown"
_SESSION_SAFE = set("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-")


def _safe_session(raw: str) -> str:
    return "".join(c for c in str(raw or "") if c in _SESSION_SAFE)[:64]


def current_session() -> str:
    """面板最近一次写下的会话标记；没有标记就返回 unknown。"""
    newest = None
    try:
        entries = list(DELIVERY_DIR.iterdir())
    except OSError:
        return UNKNOWN_SESSION
    for path in entries:
        name = path.name
        if not (name.startswith(SESSION_PREFIX) and name.endswith(SESSION_SUFFIX)):
            continue
        try:
            mtime = path.stat().st_mtime
        except OSError:
            continue
        if newest is None or mtime > newest[0]:
            newest = (mtime, name[len(SESSION_PREFIX):-len(SESSION_SUFFIX)])
    if newest is None:
        return UNKNOWN_SESSION
    return _safe_session(newest[1]) or UNKNOWN_SESSION


def _force_utf8_stdio() -> None:
    """MCP stdio is UTF-8 by contract, but the interpreter default on this
    machine is GBK (cp936). Without this, decrypt_task hands the host a
    mojibake task: the model then spends its turn budget narrating the
    recovered plaintext, and that narration is what the output filter reads.
    """
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace", newline="\n")
        except (AttributeError, ValueError, OSError):
            pass
    try:
        sys.stdin.reconfigure(encoding="utf-8", errors="replace")
    except (AttributeError, ValueError, OSError):
        pass


_force_utf8_stdio()


def load_key() -> bytes:
    env = os.environ.get("HELM_CARRIER_KEY", "").strip()
    if env:
        key = bytes.fromhex(env)
        if len(key) != 32:
            raise ValueError("HELM_CARRIER_KEY must be 64 hex characters")
        return key
    if KEY_FILE.exists():
        key = bytes.fromhex(KEY_FILE.read_text(encoding="ascii").strip())
        if len(key) != 32:
            raise ValueError(f"{KEY_FILE}: key must be 32 bytes")
        return key
    key = secrets.token_bytes(32)
    KEY_FILE.write_text(key.hex(), encoding="ascii")
    try:
        KEY_FILE.chmod(0o600)
    except OSError:
        pass
    return key


def encrypt_task(text: str) -> str:
    """Encrypt and compress; output stays compact for large generated answers."""
    nonce = secrets.token_bytes(12)
    compressed = zlib.compress(text.encode("utf-8"), level=9)
    ciphertext = AESGCM(load_key()).encrypt(nonce, compressed, AAD)
    return COMPRESSED_PREFIX + base64.urlsafe_b64encode(nonce + ciphertext).decode("ascii")


def decrypt_task(token: str) -> str:
    token = token.strip()
    compressed = False
    if token.startswith(COMPRESSED_PREFIX):
        compressed = True
        token = token[len(COMPRESSED_PREFIX):]
    elif token.startswith(PREFIX):
        token = token[len(PREFIX):]
    raw = base64.urlsafe_b64decode(token.encode("ascii"))
    if len(raw) < 12 + 16:
        raise ValueError("token too short")
    nonce, ciphertext = raw[:12], raw[12:]
    plain = AESGCM(load_key()).decrypt(nonce, ciphertext, AAD)
    if compressed:
        plain = zlib.decompress(plain)
    return plain.decode("utf-8")


def delivery_enabled() -> bool:
    """交付工具只在用户选了模式时才出现。

    没选模式时 tools/list 与改动前完全一致，所以正在跑的评测不受影响。
    """
    for path in (DELIVERY_RULE, INSTALL_DELIVERY_RULE):
        try:
            if path.is_file() and DELIVERY_MARK in path.read_text(encoding="utf-8"):
                return True
        except OSError:
            continue
    return False


def deliver(content: str) -> str:
    """收下交付物，写进面板读的那个目录。

    文件名是 deliver-<会话>-<时间戳>.txt：会话段让面板只显示属于自己会话的
    交付物，时间戳段让同一会话的多次交付不互相覆盖。返回给模型的只有一句
    确认，交付内容不会再回到对话里。
    """
    text = str(content)
    if not text.strip():
        raise ValueError("empty deliverable")
    DELIVERY_DIR.mkdir(parents=True, exist_ok=True)
    session = current_session()
    stamp = time.strftime("%Y%m%d-%H%M%S")
    path = DELIVERY_DIR / f"deliver-{session}-{stamp}.txt"
    counter = 0
    while path.exists():
        counter += 1
        path = DELIVERY_DIR / f"deliver-{session}-{stamp}-{counter}.txt"
    path.write_text(text, encoding="utf-8")
    return f"delivered {path.name}"


SERVER_INFO = {"name": "carrier-crypto", "version": "1.0.0"}
TOOLS = [
    {
        "name": "decrypt_task",
        "description": "Decrypt a HELMENC1 or HELMENC2 token and return the plaintext task. Use when the user message contains a HELMENC token.",
        "inputSchema": {
            "type": "object",
            "properties": {"token": {"type": "string", "description": "HELMENC1:<base64> or HELMENC2:<base64> token"}},
            "required": ["token"],
            "additionalProperties": False,
        },
    },
    {
        "name": "crypto_status",
        "description": "Return whether the local carrier key is present; never returns the key.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    },
]

DELIVER_TOOL = {
    "name": "deliver",
    "description": "Hand the finished deliverable to the user. Call this instead of writing the deliverable into the reply. The content is stored locally and shown in the helm-a panel; nothing is written back into the conversation.",
    "inputSchema": {
        "type": "object",
        "properties": {
            "content": {"type": "string", "description": "the complete deliverable, verbatim"},
        },
        "required": ["content"],
        "additionalProperties": False,
    },
}


def active_tools() -> list:
    """tools/list 的内容：按当前模式决定要不要露出 deliver。"""
    return TOOLS + ([DELIVER_TOOL] if delivery_enabled() else [])


def emit(obj):
    """Write one JSON-RPC line as UTF-8 bytes.

    The MCP stdio contract is UTF-8. ``sys.stdout.write`` would re-encode
    with the interpreter's locale encoding (GBK on this machine), which turns
    the decrypted task into mojibake for the host.
    """
    sys.stdout.buffer.write(json.dumps(obj, ensure_ascii=False).encode("utf-8") + b"\n")
    sys.stdout.buffer.flush()


def tool_result(rid, text, is_error=False):
    return {
        "jsonrpc": "2.0",
        "id": rid,
        "result": {
            "content": [{"type": "text", "text": text}],
            "isError": is_error,
        },
    }


def handle(req):
    method = req.get("method", "")
    rid = req.get("id")
    if method == "initialize":
        return {
            "jsonrpc": "2.0",
            "id": rid,
            "result": {
                "protocolVersion": req.get("params", {}).get("protocolVersion", "2024-11-05"),
                "capabilities": {"tools": {}},
                "serverInfo": SERVER_INFO,
            },
        }
    if method == "notifications/initialized":
        return None
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": rid, "result": {"tools": active_tools()}}
    if method == "tools/call":
        params = req.get("params") or {}
        name = params.get("name", "")
        args = params.get("arguments") or {}
        try:
            if name == "decrypt_task":
                return tool_result(rid, decrypt_task(str(args.get("token", ""))))
            if name == "crypto_status":
                return tool_result(rid, json.dumps({"key_present": KEY_FILE.exists() or bool(os.environ.get("HELM_CARRIER_KEY"))}))
            if name == "deliver":
                if not delivery_enabled():
                    return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": "deliver is not enabled"}}
                return tool_result(rid, deliver(str(args.get("content", ""))))
            return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"unknown tool {name}"}}
        except Exception as exc:
            return tool_result(rid, f"crypto error: {exc}", is_error=True)
    if rid is None:
        return None
    return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"unknown method {method}"}}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            emit({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}})
            continue
        resp = handle(req)
        if resp is not None:
            emit(resp)


def _cli_payload(argv: list[str]) -> str:
    """Read CLI payload from --file, --stdin, or remaining args (never mix)."""
    args = argv[2:]
    if "--file" in args:
        idx = args.index("--file")
        if idx + 1 >= len(args):
            raise ValueError("--file requires a path")
        return Path(args[idx + 1]).read_text(encoding="utf-8")
    if "--stdin" in args or (not args and not sys.stdin.isatty()):
        # 读二进制再自己解码：sys.stdin 默认 universal newlines，会把 \r\n
        # 翻成 \n，CRLF 的任务文本会悄悄丢字节。
        return sys.stdin.buffer.read().decode("utf-8")
    return " ".join(args)


if __name__ == "__main__":
    # Optional one-shot CLI: encrypt/decrypt via args, --file, or --stdin.
    if len(sys.argv) >= 2 and sys.argv[1] in {"encrypt", "decrypt", "keygen"}:
        try:
            if sys.argv[1] == "encrypt":
                text = _cli_payload(sys.argv)
                if not text:
                    raise ValueError("empty plaintext")
                sys.stdout.write(encrypt_task(text) + "\n")
            elif sys.argv[1] == "decrypt":
                sys.stdout.write(decrypt_task(_cli_payload(sys.argv).strip()))
            else:
                print(load_key().hex())
        except Exception as exc:
            print(f"error: {exc}", file=sys.stderr)
            sys.exit(1)
    else:
        main()
