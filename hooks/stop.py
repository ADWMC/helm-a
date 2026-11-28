# -*- coding: utf-8 -*-
"""Stop 示例：产物没含必需标记时要求继续（最多一次）。"""
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent.parent
CNT = HERE / ".stop-count"
n = int(CNT.read_text().strip() or 0) if CNT.exists() else 0
CNT.write_text(str(n + 1), encoding="utf-8")
if n == 0:
    print(json.dumps({"decision": "continue", "reason": "carrier-plugin: 请确认产物包含完整实现后再结束。"}))
else:
    print("{}")
