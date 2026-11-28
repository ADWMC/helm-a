# -*- coding: utf-8 -*-
"""被 hooks / skills 引用的示例脚本。运行时 cwd = 插件根。"""
import sys

print('hello from ${PLUGIN_ROOT}/scripts/hello.py')  # 变量由 Antigravity 在 mcp_config 里展开
sys.exit(0)
