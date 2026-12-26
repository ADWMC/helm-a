# helm-a

[English](README.en.md) · 中文

基于 Antigravity 官方插件 API（`agents`、`skills`、`mcp_config.json`、`hooks.json`、`sidecar`）构建的本地工作台插件：用无密钥本地短 ID（`TASK:<id>`）、草稿文件（`/go`）和 Windows 图片渲染替代手动加解密与反复复制粘贴。

> 说明：本插件只改变首轮 `USER_INPUT` 的进入路径，不提供传输层或云端机密性（工具返回结果仍会进入模型上下文）；也不使用 CDP 注入或修改 `app.asar`。

## 30 秒上手

1. 安装

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # 本地目录：agy plugin install ./helm-a
   ```

2. 打开面板（无需每次手工查找）：
   - 左侧栏图标打开完整管理视图（`/full`，`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）。
   - 顶部工具栏按钮打开精简发送面板（`/`，`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）。
   - 新会话顶部会出现仅 UI 可见的「打开 helm-a 面板」入口胶囊。

3. 选 agent：在输入框模型下拉中选择 `Main Agent → pojia`（CLI：`agy --agent pojia`）。

4. 在面板写任务，按 `Ctrl+Enter` 提交：
   - **直接发送**（默认）：调用宿主 `sendMessage` 直接发出 `TASK:<id>`。
   - **放进输入框**：以引用胶囊加入当前输入框。
   - **只复制短 ID**：写入剪贴板。
   - **转成图片**（`Ctrl+Shift+Enter`，仅 Windows）：渲染 PNG 并写入剪贴板，临时文件立即删除。

5. 免面板路径：
   - 在管理视图编辑并保存 `~/.gemini/helm-a/draft.md`，在任意会话里发 `/go`。
   - 或运行 `node scripts/quick_clip.mjs`（剪贴板文本 → `TASK:<id>`） / `node scripts/quick_clip.mjs --image`（剪贴板文本 → PNG）。

6. 可选免弹窗：在 Antigravity 权限规则里加入 `mcp(helm-a_helm-task/*)`（Allow）。

## 主要组件

| 组件 | 路径 | 作用 |
|---|---|---|
| Agent | `agents/pojia.md` | 工作区操作规范与 `tools:` 白名单 |
| Skill | `skills/go/SKILL.md` | `/go` 触发读取 `draft.md` |
| MCP | `scripts/task_mcp.mjs`（`helm-task`） | `get_task`、`read_draft`（`eager: true`，零第三方依赖） |
| Hooks | `scripts/hooks/session_start.mjs`、`prompt_guard.mjs` | 新会话入口胶囊与首轮明文拦截（Node.js，fail-open） |
| Sidecar | `sidecars/dashboard/` | 精简发送面板（`/`）与完整管理视图（`/full`） |
| 公共存储 | `scripts/lib/store.mjs` | 默认 `~/.gemini/helm-a`（可用 `HELM_A_DATA_DIR` 覆盖） |

## 常用命令

```bash
node --test tests/test_helm_a.mjs
python -m unittest tests.test_output_gate
agy plugin validate --json .
agy plugin uninstall helm-a
```

## 文档

- [`docs/PANEL.md`](docs/PANEL.md) — 面板与三种提交模式
- [`docs/SPEC.md`](docs/SPEC.md) — 产品范围与边界说明
- [`docs/OUTPUT-GATE.md`](docs/OUTPUT-GATE.md) — 评测与输出闸工具说明
- [`CHANGELOG.md`](CHANGELOG.md) — 版本记录

## 许可

GNU GPL v3 或任何更新版本，见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。
