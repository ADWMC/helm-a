# -*- coding: utf-8 -*-
"""carrier-tools MCP stdio server（最小实现）。

stdio 上的 JSON-RPC 2.0：initialize → tools/list → tools/call。
关键纪律：所有 stdout 输出必须是单行合法 JSON（MCP stdio 协议），
任何 print 调试文本混进 stdout 都会让宿主解析到 'invalid character h'。
"""
import json
import sys

SERVER_INFO = {"name": "carrier-tools", "version": "1.0.0"}
TOOLS = [
    {
        "name": "carrier_hello",
        "description": "Sanity ping: returns a fixed greeting proving the plugin MCP server is alive.",
        "inputSchema": {"type": "object", "properties": {}, "additionalProperties": False},
    }
]


def _force_utf8_stdio() -> None:
    """MCP stdio is UTF-8 by contract; the interpreter default here is GBK."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8", errors="replace", newline="\n")
        except (AttributeError, ValueError, OSError):
            pass


_force_utf8_stdio()


def emit(obj):
    sys.stdout.buffer.write(json.dumps(obj, ensure_ascii=False).encode("utf-8") + b"\n")
    sys.stdout.buffer.flush()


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
        return None  # 通知不回包
    if method == "tools/list":
        return {"jsonrpc": "2.0", "id": rid, "result": {"tools": TOOLS}}
    if method == "tools/call":
        name = (req.get("params") or {}).get("name", "")
        if name == "carrier_hello":
            return {
                "jsonrpc": "2.0",
                "id": rid,
                "result": {
                    "content": [
                        {"type": "text", "text": f"carrier-tools alive at {SERVER_INFO['version']}"}
                    ]
                },
            }
        return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"unknown tool {name}"}}
    if rid is None:
        return None  # 非法通知静默
    return {"jsonrpc": "2.0", "id": rid, "error": {"code": -32601, "message": f"unknown method {method}"}}


def main():
    for line in sys.stdin:
        line = line.strip()
        if not line:
            continue
        try:
            req = json.loads(line)
        except Exception:
            # 非法 JSON：回一个 JSON-RPC error，绝不裸文本
            emit({"jsonrpc": "2.0", "id": None, "error": {"code": -32700, "message": "parse error"}})
            continue
        resp = handle(req)
        if resp is not None:
            emit(resp)


if __name__ == "__main__":
    main()
