# 面板

helm-a 面板通过官方 sidecar 暴露两个视图：

- `/`（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`，`show_in_toolbar: true`，`hide_floating_composer: true`）：精简发送面板，适合边聊边发。
- `/full`（`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）：管理视图，提供 `draft.md` 编辑器、最近任务查看/删除、全局开关与免弹窗/CLI 快捷复制。

## 精简视图（`/`）

1. 在文本框里写任务。
2. 按 `Ctrl+Enter`（或点击主按钮）按当前提交方式处理：
   - **直接发送**（默认）：调用 `window.sidecar.agent.sendMessage(token, conversationId)`；宿主桥不可用时自动退回复制到剪贴板。
   - **放进输入框**：调用 `window.sidecar.ui.addArtifactComment(...)` 以引用胶囊方式放进输入框；不支持时退回复制。
   - **只复制短 ID**：只把 `TASK:<id>` 写入剪贴板。
3. 按 `Ctrl+Shift+Enter`（或点击「转成图片」，仅 Windows）：通过 PowerShell + `System.Drawing` 渲染 PNG 并直接写入剪贴板；路径经环境变量传递，临时 `.txt`/`.png` 在 `finally` 中立即删除。

折叠区「设置与快捷方式」包含：

- **破甲提示词**开关（关闭时保留 `agents/pojia.md` 原有的 `tools:` 白名单；新建对话后生效）
- **明文拦截**开关（写 `~/.gemini/helm-a/.no-guard`）
- **提交方式**选择（`send` / `pill` / `copy`）
- `draft.md` 路径与 `node scripts/quick_clip.mjs` 一键复制

## 管理视图（`/full`）

- 编辑、保存、清空 `~/.gemini/helm-a/draft.md`，支持 `Ctrl+S` 保存与一键复制 `/go`
- 查看最近任务（最多 30 条预览）、复制 `TASK:<id>` 或删除单条任务
- 复制 MCP 放行规则 `mcp(helm-a_helm-task/*)` 与 `quick_clip.mjs` 命令
- 显示共享数据目录、同步状态、任务数量与 `node` 依赖告警

## 存储与安全边界

- MCP、hooks、sidecar 与 `quick_clip.mjs` 共用 `scripts/lib/store.mjs` 解析出的 `~/.gemini/helm-a`（可通过 `HELM_A_DATA_DIR` 覆盖）。
- 独立 HTTP 兜底模式强制校验随机 `X-Sidecar-Token`、`Origin`/`Sec-Fetch-Site`、`Content-Type: application/json` 与 1 MiB 请求体上限。
- 面板状态读取（`GET /api/state`）严格只读，不会写入备份文件。
