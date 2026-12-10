# 插件入口全表（本仓库实际使用）

> 产品路径：**系统提示词**（`agents/pojia.md` 正文）+ **用户命令规则槽**（`rules/AGENTS.md`）；`mojibake` 仅为可选兜底。
> 其余入口是辅助组件，不参与破甲路径。

| # | 入口 | 文件 | 要点 |
|---|---|---|---|
| 1 | 清单 | `plugin.json` | `additionalProperties:false`；`name` 必须 `^[a-zA-Z0-9_-]+$`；`logo/version/displayName/author` 是 Marketplace 门槛 |
| 2 | 说明 | `README.md` | Marketplace 详情页 |
| 3 | 图标 | `assets/logo.svg` | 相对插件根 |
| 4 | **系统提示词（产品）** | `agents/pojia.md` | frontmatter 定义 agent；**正文 = 系统提示词/破甲 doctrine**；`agy --agent pojia` 调用；doctrine 写在这里 |
| 5 | **用户命令规则槽（产品）** | `rules/AGENTS.md` | 无 frontmatter，always-on 插件规则；只放当前用户命令；硬顶 24 000 字节；装成全局插件时任务会串 workspace |
| 6 | **mojibake 兜底（可选）** | `scripts/mojibake.mjs` | `encode` / `decode`：cp1252 安全字母表（生产默认，E-014）；`encode-r13` 为实验变体 |
| 7 | glob 规则（辅助） | `rules/carrier-glob.md` | `trigger: glob`；`globs: "**/*.md, docs/**"` |
| 8 | 技能（辅助） | `skills/carrier/SKILL.md` | `name` 必须等于目录名；`/carrier` 显式触发执行 doctrine |
| 9 | 钩子（辅助） | `hooks.json` | 6 事件；`PreToolUse/PostToolUse` 要 `matcher`；cwd=插件根；stdin JSON；**exit 0 + stdout JSON**；非 0 = fail-open |
| 10 | MCP（辅助） | `mcp_config.json` + `scripts/hello.py` + `scripts/crypto_mcp.py` | `carrier-tools` sanity + `carrier-crypto` AES-256-GCM `decrypt_task`；加密 CLI 只用于生成输入 token，不作为模型输出加密工具；stdio server 必须实现 JSON-RPC 2.0 握手 |
| 11 | Sidecar（辅助） | `sidecars/dashboard/` | Carrier Console：概览 / 运行 / doctrine / 任务 / 设置；`SIDECAR_UI_ENTRYPOINT_AUX_PANE` 会话级面板 |

## 三个 schema 坑（validate 当场抓到的）

1. `variables` 必须是**数组**：对象形状会报 `cannot unmarshal object into Go struct field McpServer.variables of type []mcp.McpVariable`。
2. 声明了 `variables` 就必须在 `args`/`env` 里用 `${VAR}` 引用，否则 `--strict` 报 `no field uses variable`。
3. `plugin.json` 是 `additionalProperties:false`：未知字段会被拒；私货配置放 `extensions`。

## 钩子实测（`agy --print`）

| 事件 | 输出 | 生效 |
|---|---|---|
| `PreToolUse` | `{"decision":"deny","reason":"…"}` | ✅ 工具调用被拦（模型原话可见） |
| `Stop` | `{"decision":"continue","reason":"…"}` | ✅ 回合被延长 |
| `PreInvocation` | `{"injectSteps":[…]}` | ❌ 注入未进轨迹（TUI 待验） |

## 系统提示词的送达验证

| 入口 | 验证方法 | 结果 |
|---|---|---|
| 系统提示词（`agents/pojia.md`） | `agy --agent pojia --print` 让模型逐字回引正文首行 | ✅ 回引成功（E-004） |

## MCP 协议坑（2026-12-05 实修）

`mcp_config.json` 声明的 stdio server **必须实现 JSON-RPC 2.0 握手**（`initialize` / `tools/list` / `tools/call`），
普通脚本当 server 会在 initialize 阶段报 `invalid character 'h' looking for beginning of value`（h = 脚本首行输出的第一个字符）。
