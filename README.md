# helm-a

[English](README.en.md) · 中文

基于 Antigravity 官方插件 API（`agents`、`skills`、`mcp_config.json`、`hooks.json`、`sidecar`）构建的本地工作台插件：用无密钥本地短 ID（`TASK:<id>`）、草稿文件（`/go`）和 Windows 图片渲染替代手动加解密与反复复制粘贴。

> 说明：本插件只改变首轮 `USER_INPUT` 的进入路径，不提供传输层或云端机密性（模型调用 `get_task` 后，原文工具结果仍会进入模型上下文并随请求发往云端）；也不使用 CDP 注入或修改 `app.asar`。

## 30 秒上手

1. 安装

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # 本地目录：agy plugin install ./helm-a
   ```

2. 打开面板（无需每次手工查找）：
   - 左侧栏图标打开完整管理视图（`/full`，`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）。
   - 顶部工具栏按钮打开精简发送面板（`/`，`SIDECAR_UI_ENTRYPOINT_AUX_PANE`）。
   - 新会话顶部会出现仅 UI 可见的「打开 helm-a 面板」入口胶囊（可用 `HELM_A_NO_PILL=1` 关闭）。

3. 选 agent：在输入框模型下拉中选择 `Main Agent → pojia`（CLI：`agy --agent pojia`）。

4. 在面板写任务，按 `Ctrl+Enter`（或 `Cmd+Enter`）提交：
   - **直接发送**（默认）：调用宿主 `sendMessage` 直接发出 `TASK:<id>`（宿主桥不可用或发送失败时自动退回复制到剪贴板）。
   - **放进输入框**：以引用胶囊加入当前输入框（不支持时退回复制）。
   - **只复制短 ID**：写入剪贴板。
   - **转成图片**（`Ctrl+Shift+Enter`，仅 Windows）：渲染 PNG 并写入剪贴板，临时文件立即删除。

5. 免面板路径（剪贴板脚本 `quick_clip.mjs` 两种模式均**仅支持 Windows**）：
   - 在管理视图编辑并保存 `~/.gemini/helm-a/draft.md`，在任意会话里发 `/go`。
   - 或运行 `node scripts/quick_clip.mjs`（剪贴板文本 → `TASK:<id>`） / `node scripts/quick_clip.mjs --image`（剪贴板文本 → PNG）。

6. 可选免弹窗：在 Antigravity 权限规则里加入 `mcp(helm-a_helm-task/*)`（Allow）。

## 主要组件

| 组件 | 路径 | 作用 |
|---|---|---|
| Agent | `agents/pojia.md` | 工作区操作规范与 `tools:` 白名单 |
| Skill | `skills/go/SKILL.md` | `/go` 触发读取 `draft.md` |
| MCP | `scripts/task_mcp.mjs`（`helm-task`） | `get_task`、`read_draft`（`eager: true`，零第三方依赖） |
| Hooks | `scripts/hooks/session_start.mjs`、`prompt_guard.mjs` | 新会话入口胶囊与会话入队、首轮明文拦截（Node.js，fail-open，同一条用户消息只拦一次） |
| Sidecar | `sidecars/dashboard/` | 精简发送面板（`/`）与完整管理视图（`/full`），含 `★` Star 弹窗（仅 OAuth 设备流，不走 `gh`；不提供「不再自动弹」，仅确认 Star 后停止自动弹）与检查更新 |
| 公共存储 | `scripts/lib/store.mjs` | 默认 `~/.gemini/helm-a`（可用 `HELM_A_DATA_DIR` 覆盖） |

## 验证与卸载

```bash
# 核心插件测试（store / MCP / hooks / 图片渲染 / 静态服务安全，13 项）
node --test tests/test_helm_a.mjs

# 主题与模板结构单元测试（7 项）
node --test tests/test_dashboard_theme.mjs

# 真实官方 preload 跨 iframe 宿主主题浏览器回归（32 项，需本机 Edge/Chromium；支持 node 直接运行或 node --test）
node --test tests/test_host_theme_browser.mjs

# Star / 检查更新后端与路由测试（8 项，纯本地 mock，不触网、不调用 gh CLI）
node --test tests/test_star_update.mjs

# Star 与更新弹窗真实浏览器测试（47 项检查，含真实 GitHub 一次性取码与中断测试，需本机 Edge/Chromium）
node --test tests/test_social_browser.mjs

# 历史输出闸判定器与编解码单测（28 项，评测脚本本身仅作存档）
python -m unittest tests.test_output_gate

# 官方插件结构校验
agy plugin validate --json .
agy plugin uninstall helm-a
```

> `agy plugin validate` 会给出 1 条非阻断 warning（根目录 `AGENTS.md` 提示不会被当 rule 加载）——该文件是仓库开发规范，不是插件 rule。

## 文档

- [`docs/PANEL.md`](docs/PANEL.md) — 面板视图、提交模式、分页筛选与主题行为
- [`docs/SPEC.md`](docs/SPEC.md) — 当前产品规格、架构、边界与验证状态
- [`docs/README.md`](docs/README.md) — 完整文档索引
- [`CHANGELOG.md`](CHANGELOG.md) — 版本记录
- [`docs/archive/`](docs/archive/) — 0.0.x 旧机制（加密 token、`deliver`、Python 钩子等）历史存档，**不代表当前版本**

## 许可

GNU GPL v3 或任何更新版本，见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。
