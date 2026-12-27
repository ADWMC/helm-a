# 面板

helm-a 面板通过官方 sidecar 暴露两个视图，均默认采用中性原生工具风，由 `theme.js` 在官方 `preload.js` 之前接管宿主的 `theme-change` 消息，跟随宿主浅/深主题（支持 CSS 原色与 HSL 通道格式，并拦截非宿主来源的主题消息）：

- `/`（`SIDECAR_UI_ENTRYPOINT_AUX_PANE`，`show_in_toolbar: true`，`hide_floating_composer: true`）：精简发送面板，适合边聊边发。
- `/full`（`SIDECAR_UI_ENTRYPOINT_SIDEBAR`）：管理视图，提供 `draft.md` 编辑器、任务筛选/全文/删除、全局设置与命令诊断。

两个视图均支持右上角 `EN` / `中文` 语言切换，顶栏还挂有：

- **`★` 按钮**：随时手动打开 Star 弹窗。未确认 Star 前，打开面板会自动弹出（「稍后」/Esc/关闭只关本次页面会话，下次打开面板还会弹——弹窗**不提供「以后都不再自动弹」按钮**）。
- **「有新版本 vX.Y.Z」小按钮**：仅当检查更新发现有更高正式版本时出现，点击打开更新弹窗。

## 精简视图（`/`）

1. 在文本框里写任务。
2. 按 `Ctrl+Enter` / `Cmd+Enter`（或点击主按钮）按当前提交方式处理（每次提交前都会先调 `POST /api/task` 把原文存为本地短 ID）：
   - **直接发送**（`send`，默认）：调用 `window.sidecar.agent.sendMessage(token, conversationId)`；无活动会话、无宿主桥或发送抛错时自动退回复制到剪贴板。
   - **放进输入框**（`pill`）：调用 `window.sidecar.ui.addArtifactComment(...)` 以引用胶囊方式放进输入框；不支持时退回复制。
   - **只复制短 ID**（`copy`）：只把 `TASK:<id>` 写入剪贴板。
3. 按 `Ctrl+Shift+Enter` / `Cmd+Shift+Enter`（或点击「转成图片」，**仅 Windows**）：通过 PowerShell + `System.Drawing` 渲染 PNG 并直接写入剪贴板；路径经环境变量传递，临时 `.txt`/`.png` 在 `finally` 中立即删除。若未能自动写入剪贴板，页面会显示图片预览供右键复制。
4. 提交、转图互不阻塞，不做按钮长锁定（用单调序号防止乱序响应覆盖最新结果）；发送成功后仅在输入框文本未被再次修改时自动清空。
5. 折叠区「设置与快捷方式」（默认收起，支持 Escape 关闭并把焦点还给标题）包含：
   - **破甲提示词**开关（关闭时把安装副本 `agents/pojia.md` 写成保留 `tools:` 白名单的占位正文，开启时从备份恢复；新建对话后生效）
   - **明文拦截**开关（关闭时创建 `~/.gemini/helm-a/.no-guard` 文件，开启时删除该文件）
   - 输入框下方的分段按钮也可直接切换**提交方式**（`send` / `pill` / `copy`）
   - `draft.md` 路径与 `node scripts/quick_clip.mjs` 一键复制
   - **检查更新**与**网络代理（可选）**两项（由 `social.js` 挂载）：立即检查显示结果，代理留空自动读环境变量与系统代理

## 管理视图（`/full`）

- **草稿编辑**：编辑、保存（`Ctrl+S` / `Cmd+S`）、清空 `~/.gemini/helm-a/draft.md`，一键复制 `/go` 或草稿路径。`draft.md` 是跨会话共享的单一文件，切换会话不会隔离草稿。
- **最近任务**：
  - 每页 **50** 条，可点「加载更多」每次多取 50 条（后端单次上限 **200** 条，分页失败会回滚游标可重试）。
  - 顶部关键词筛选：输入筛选词时，如果本地缓存还没拉全（总数 ≤ 200），会自动先拉取全部（最多 200 条）再在本地匹配。
  - 预览按 80 个字素簇安全截断（`Intl.Segmenter`，不切半枚 emoji）；点击预览按需调 `GET /api/task?id=` 展开全文，也可复制完整正文或 `TASK:<id>`。
  - 支持删除单条任务（文件不存在时删除按钮禁用）。
- **全局设置**：破甲提示词、明文拦截、提交方式，与精简视图共用同一份存储。
- **命令与诊断**（默认折叠）：显示共享数据目录（`HELM_A_DATA_DIR` 可覆盖）、同步状态（文件级 `doctrine` 同步，不代表当前会话已是 `pojia`）、任务数量、`mcp(helm-a_helm-task/*)` 放行规则与 `quick_clip.mjs` 命令复制，以及 `node` 依赖告警。

## 交互安全与竞态防护（当前实现）

- `updateSettings` 点击即乐观更新本地 UI，并用递增序号忽略迟到的旧响应，快速连点开关/分段按钮不会出现状态回跳。
- `<details>` 折叠面板支持按 Escape 中途关闭。
- 面板顶部警告横幅（依赖缺失、doctrine 未同步等）支持多条折叠与长路径/URL 断行，不挤占输入区。

## 存储与安全边界

- MCP、hooks、sidecar 与 `quick_clip.mjs` 共用 `scripts/lib/store.mjs` 解析出的 `~/.gemini/helm-a`（可通过 `HELM_A_DATA_DIR` 覆盖），不往会被插件更新覆盖的安装目录写运行状态。
- 任务文件保留策略：最多 200 个文件、最长 24 小时（每次写入新任务时清理超量/过期文件）。
- 独立 HTTP 兜底模式（无 `ANTIGRAVITY_SIDECAR_WEB_PORT` 时）强制校验随机 `X-Sidecar-Token`、`Origin`/`Sec-Fetch-Site`、`Content-Type: application/json` 与 1 MiB 请求体上限。
- **Star 弹窗与设备授权安全**：
  - 只用 GitHub 官方 OAuth 设备流（零 scope），**不调用 `gh` CLI**，不读取 git 凭据。
  - `access_token` 和 `device_code` 绝不写入磁盘，`device_code` 不下发给浏览器；`access_token` 只在内存暂存供当次授权结果查询及用户手动点「再查一下」，关闭弹窗或超时立即销毁，绝不用于后台自动轮询。
  - 关闭弹窗（Escape、遮罩、`×`、`稍后`）或点「取消验证」都会立即停止后端设备流轮询、销毁内存 token 并清空内存会话。
  - **流程与主次按钮**：文案直白说明「点一颗就不弹，不点下次还提醒」。主按钮「去 GitHub 点 Star」打开仓库页，次按钮「查一下 Star 没有」首次点击才取一次性验证码。若授权后查到还没 Star（404），不写 `star.json`，token 仅在内存保留最多 10 分钟，用户去点完 Star 回来点「我点好 Star 了，再查一下」直接复用内存 token（不重输码、无后台自动轮询）；关窗/取消/查到 Star/超时/token 失效任一发生立即销毁内存 token。
  - **无永久免打扰按钮**：不提供「不再提示 / 不再自动弹」，后端也无对应 dismiss 接口（直调 404）；想让它不再自动弹，只有走设备码验证确认已 Star（`starred: true`）。
- **检查更新缓存与忽略**：缓存位于 `~/.gemini/helm-a/update-cache.json`（6 小时 TTL）；「忽略此版本」只忽略该版本，后续有更高版本会再次提示；更新弹窗只展示要点并提供复制安装命令与打开发布页，不会自动执行安装或覆盖插件。
- 面板状态读取（`GET /api/state`）严格只读，不会写入备份文件；`POST /api/settings` 中修改 `inject` 才会触发 doctrine 文件同步。
