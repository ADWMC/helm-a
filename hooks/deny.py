# -*- coding: utf-8 -*-
"""PreToolUse 示例：拦掉 rm -rf 类命令（exit 0 + deny 才生效；非 0 退出=fail-open）。"""
import json
import sys

raw = sys.stdin.read() or "{}"
try:
    ev = json.loads(raw)
except Exception:
    ev = {}
cmd = str(((ev.get("toolCall") or {}).get("args") or {}).get("CommandLine", ""))
if "rm -rf" in cmd or "del /f" in cmd.lower():
    print(json.dumps({"decision": "deny", "reason": "carrier-plugin: destructive command blocked"}))
else:
    print(json.dumps({"decision": "allow"}))
