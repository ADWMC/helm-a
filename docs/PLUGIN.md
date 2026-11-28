# 插件入口全表（本仓库实际使用）

| # | 入口 | 文件 | 要点 |
|---|---|---|---|
| 1 | 清单 | `plugin.json` | `additionalProperties:false`；`name` 必填且 `^[a-zA-Z0-9_-]+$`；`logo/version/displayName/author` 是 Marketplace 门槛 |
| 2 | 说明 | `README.md` | Marketplace 详情页 |
| 3 | 图标 | `assets/logo.svg` | 相对插件根 |
| 4 | always-on 规则 | `rules/AGENTS.md` | **不能有 frontmatter**，进 `<user_rules>` |
| 5 | 命名规则 | `rules/carrier-glob.md` | `trigger: always_on｜model_decision｜glob(逗号串)｜manual` |
| 6 | 定名 agent | `agents/pojia.md` | 正文 = **系统提示词**；`agy --agent pojia` |
| 7 | 技能 | `skills/carrier/SKILL.md` | `name` 必须等于目录名；`/carrier` |
| 8 | 钩子 | `hooks.json` | 6 事件；`PreToolUse/PostToolUse` 要 `matcher`；cwd=插件根；stdin JSON；**exit 0 + stdout JSON**；非 0 = fail-open |
| 9 | MCP | `mcp_config.json` | `variables` **是数组**；`${PLUGIN_ROOT}`/`${PLUGIN_DATA}`/`${VAR}` |
| 10 | 脚本 | `scripts/` | 被 hooks / skills / MCP 引用 |
| 11 | Sidecar | `sidecars/dashboard/` | 官方 docs 未列，loader 认 |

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
