# 更新日志

本文件记录 helm-a 每个版本的变更。格式：版本号 → 新增 / 变更 / 修复 / 删除 / 已知。

## 0.0.3 — 2026-12-13

### 修复

- **pojia 缺工具**：自定义 agent 默认只拿到只读与协调类工具，没有 `write_file`、`edit_file`、`run_command`、`invoke_subagent`、`define_subagent`、`manage_subagents`、`ask_question`，表现为「只能对话不能干活」。frontmatter 显式列出 `tools` 白名单后全部恢复。
- `call_mcp_tool`、`list_resources`、`read_resource` 不能写进白名单（宿主会报 `unknown component ... not found in registry`），它们运行时仍然可用。

### 新增

- sidecar 诊断端点 `GET /api/meta?session=<会话 id>`：返回该会话的 agent 元数据（系统提示词、工具、MCP、策略），排查「没工具」用。

### 变更

- README 中英两份按 humanizer / humanizer-zh 过了一遍：去掉装饰性加粗、箭头和「不只是 X」句式，上手步骤的顺序理顺。

## 0.0.2 — 2026-12-13

### 新增

- **按 agent 门控**：插件的 hooks 和 MCP 工具只在 pojia 会话里生效，普通会话不再受影响。
  - sidecar 用 `agentapi get-conversation-metadata` 读会话的系统提示词，判定它是不是 pojia，结果写进 `sidecars/dashboard/data/agents.json`（每 30 秒补扫一次）。
  - `hooks/helm_gate.py` 只读这个文件；非 pojia 会话和未知会话一律放行、不写盘、不延长回合。
  - token 改成 `{sid, task}` 信封（任务原文一字不改），`decrypt_task` 校验 `sid` 必须是 pojia 会话；`deliver` 同样校验。
  - 面板在非 pojia 会话顶部显示红字提示。
- README 补上「选 agent」这一步和对应的常见问题。

### 变更

- 面板四块：破甲提示词 / 被拦后自动继续 / 回答去哪 / 手动加密器，新增中英 i18n（右上角切换）。
- 图标换成 Ha 字母标（圆体几何，深 / 浅两套）。
- 许可证：MIT → GPL-3.0-or-later。
- README 重写为「吸引 + 上手」，技术细节移到 `docs/`，新增 `README.en.md`；`docs/PANEL.md` 按现在的面板重写。

### 修复

- 重装插件会把明文拦截 hook 关掉（`carrier-tokenize.enabled`）→ 改回开启。
- 新装缺交付规则时，sidecar 启动自动补一份。
- 缺 python / node 时面板顶部红字提示（之前是静默失效）。

### 删除

- 提前定性前缀、安全策略开关与定性版 doctrine、`/api/health`、未用脚本。
- `rules/carrier-glob.md`：它是对任何碰 Markdown 的会话都生效的全局规则。

### 已知

- `rules/AGENTS.md` 规则槽、`skills/carrier`、`carrier-tools` MCP 仍是全局（当前内容无害）。
- token 信封是破坏性变更：0.0.2 之前生成的 token 会被拒绝，需要回面板重新加密。
- 测试套件待清理：面板重写后有一批旧断言已经失效。
- 反作弊绕过类任务仍会被云侧输出闸拦（模型层已打通，见 `docs/OUTPUT-GATE.md`）。

## 0.0.1 — 2026-12-13

首个发布。

- agent `pojia`：doctrine 写在 `agents/pojia.md` 正文，作为系统提示词。
- 面板：破甲提示词开关、被拦后自动继续、回答去哪、手动加密器。
- 输入通道：面板加密成 `HELMENC2:` token，或渲染成图片；模型用本地 `carrier-crypto` 的 `decrypt_task` 解密。
- 输出通道：成品写进工作区文件，总结通过 `deliver` 交到面板。
- hooks：明文拦截、被拦自动继续、工作记录、路径与命令守卫。
