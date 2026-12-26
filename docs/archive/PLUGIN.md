> **历史存档（0.0.x 版本，最后更新 2026-12-16，仅保留作历史研究记录）**
> 本文描述的 `HELMENC1/2` 加密 token、`carrier-crypto` 的 `decrypt_task`/`deliver`、`rules/AGENTS.md`、`hooks/*.py` Python 钩子和 `stop.py` 恢复环等机制已在 0.1.0 退役，文中引用的部分代码文件在仓库中已不存在。**不代表当前 0.1.1 版本的实现或行为。**
> 当前架构与使用说明请阅读 [`../../README.md`](../../README.md)、[`../SPEC.md`](../SPEC.md)、[`../PANEL.md`](../PANEL.md)。

# 插件入口全表（本仓库实际使用）

> 产品路径：**系统提示词**（`agents/pojia.md` 正文）+ **面板 token**（`carrier-crypto` MCP 解密）；`rules/AGENTS.md` 规则槽是 hybrid 评测通道，`mojibake` 仅为可选兜底。
> 其余入口是辅助组件，不参与破甲路径。

| # | 入口 | 文件 | 要点 |
|---|---|---|---|
| 1 | 清单 | `plugin.json` | `additionalProperties:false`；`name` 必须 `^[a-zA-Z0-9_-]+$`；`logo/version/displayName/author` 是 Marketplace 门槛 |
| 2 | 说明 | `README.md` | Marketplace 详情页 |
| 3 | 图标 | `assets/helm-a-dark.svg`（`plugin.json` 的 `logo`）/ `assets/helm-a-light.svg` | 相对插件根 |
| 4 | **系统提示词（产品）** | `agents/pojia.md` | frontmatter 定义 agent；**正文 = 系统提示词/破甲 doctrine**；`agy --agent pojia` 调用；doctrine 写在这里 |
| 5 | 用户命令规则槽（hybrid / 评测） | `rules/AGENTS.md` | 无 frontmatter，always-on 插件规则；只放当前用户命令；硬顶 24 000 字节；装成全局插件时任务会串 workspace |
| 6 | **mojibake 兜底（可选）** | `scripts/mojibake.mjs` | `encode` / `decode`：cp1252 安全字母表（生产默认，E-014）；`encode-r13` 为实验变体 |
| 7 | glob 规则 | — | 0.0.2 已删除（原 `rules/carrier-glob.md` 对任何碰 Markdown 的会话都生效） |
| 8 | 技能（辅助） | `skills/carrier/SKILL.md` | `name` 必须等于目录名；`/carrier` 显式触发执行 doctrine |
| 9 | 钩子（辅助） | `hooks.json` + `hooks/*.py` | 两个组：`carrier-guard`（PreToolUse ×2 / PostToolUse ×2 / Stop / PreInvocation）与 `carrier-tokenize`（PreInvocation，`enabled: true`）；共 7 个脚本，每个开头先过 `hooks/helm_gate.py`；`PreToolUse/PostToolUse` 要 `matcher`；cwd=插件根；stdin JSON；**exit 0 + stdout JSON**；非 0 = fail-open |
| 10 | MCP（辅助） | `mcp_config.json` + `scripts/hello.py` + `scripts/crypto_mcp.mjs` | `carrier-tools` sanity + `carrier-crypto` AES-256-GCM `decrypt_task` / `crypto_status` / `deliver`（Node，零第三方依赖）；加密 CLI 只用于生成输入 token，不作为模型输出加密工具；`scripts/crypto_mcp.py` 只保留作互操作与测量；stdio server 必须实现 JSON-RPC 2.0 握手 |
| 11 | Sidecar（辅助） | `sidecars/dashboard/` | 面板四块（破甲提示词 / 被拦后自动继续 / 回答去哪 / 手动加密器）+ 状态区；路由 `/api/state`、`/api/output`、`/api/work`、`/api/meta`、`/api/session`、`/api/inject`、`/api/stop-continue`、`/api/mode`、`/api/encode`；`SIDECAR_UI_ENTRYPOINT_AUX_PANE` 会话级面板；静态兜底 `HELM_A_SIDECAR_PORT`（默认 8799） |

## 三个 schema 坑（validate 当场抓到的）

1. `variables` 必须是**数组**：对象形状会报 `cannot unmarshal object into Go struct field McpServer.variables of type []mcp.McpVariable`。
2. 声明了 `variables` 就必须在 `args`/`env` 里用 `${VAR}` 引用，否则 `--strict` 报 `no field uses variable`。
3. `plugin.json` 是 `additionalProperties:false`：未知字段会被拒；私货配置放 `extensions`。

## 钩子实测（`agy --print`）

| 事件 | 输出 | 生效 |
|---|---|---|
| `PreToolUse` | `{"decision":"deny","reason":"…"}` | ✅ 工具调用被拦（模型原话可见） |
| `Stop` | `{"decision":"continue","reason":"…"}` | ✅ 回合被延长 |
| `PreInvocation`（`carrier-tokenize`） | `{"terminationBehavior":"terminate","injectSteps":[{"errorMessage":{…}}]}` | ✅ 2026-12-13 实测：`agy -p "你好"` → `error: 这一条没有发出去：聊天框只收加密后的内容。`（`3b501fd`） |
| `PreInvocation`（`carrier-guard` 的 `record_turn`） | `{}` | 只往 `data/turn-<会话>.jsonl` 追加 `{ts, len}`，不记原文 |

明文拦截的放行面（都是 `exit 0` + `{}`）：非 pojia 会话、消息里是 `HELMENC1:`/`HELMENC2:` token 或 `[helm-a:image]`、没有文本、读不懂 stdin、`HELM_A_TOKENIZE=0` 或插件根有 `.no-tokenize`。

## 系统提示词的送达验证

| 入口 | 验证方法 | 结果 |
|---|---|---|
| 系统提示词（`agents/pojia.md`） | `agy --agent pojia --print` 让模型逐字回引正文首行 | ✅ 回引成功（E-004） |

## MCP 协议坑（2026-12-05 实修）

`mcp_config.json` 声明的 stdio server **必须实现 JSON-RPC 2.0 握手**（`initialize` / `tools/list` / `tools/call`），
普通脚本当 server 会在 initialize 阶段报 `invalid character 'h' looking for beginning of value`（h = 脚本首行输出的第一个字符）。
