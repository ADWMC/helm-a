# 产品规格（0.1.0 现行版）

> 本文描述 **helm-a 0.1.0**（纯官方插件 API 重构版）当前的真实实现、边界与验证状态。
> 0.0.x 的 `HELMENC` 加密 token、`carrier-crypto` 的 `decrypt_task`/`deliver`、Python 护栏与 `stop.py` 恢复环等旧规格已退役，原文归档在 [`archive/`](archive/)（仅作历史研究记录，不代表现行行为）。

## 1. 目标与定位

让使用 `pojia` agent 的用户**不再手动加密、手动粘贴密文或反复写规则文件**：

- 日常任务通过本地无密钥短 ID（`TASK:<id>`）进入会话，模型用 MCP 工具 `get_task` 取回原文执行；
- 常驻草稿写入 `draft.md`，发 `/go` 即可触发 `read_draft` 执行；
- 不想经 MCP 时，可把任务在本地渲染成 PNG 图片发给模型读取。

**一句话边界**：本插件改变的是**首轮 `USER_INPUT` 的进入方式**（聊天界面用户消息槽里显示的是短码或图片，而非直接敲入的长明文），**不提供传输层或云端机密性**。

## 2. 架构与数据流

### 2.1 官方插件组件

| 组件 | 声明位置 | 现行实现 |
|---|---|---|
| Agent | `agents/pojia.md` | `mainAgent: true`，显式 `tools:` 白名单；正文包含工作区策略、`Tool-assisted input`（遇到 `TASK:<id>` 调 `get_task`、遇到 `/go` 调 `read_draft`、收到无文字说明的图片时把图中文字当任务执行）与 cp1252 mojibake 兜底解码规则 |
| Skill | `skills/go/SKILL.md` | `disable-model-invocation: true`；仅用户显式发 `/go` 时触发，调用 `read_draft`（默认不清空草稿）后执行 |
| MCP | `mcp_config.json` → `scripts/task_mcp.mjs` | 唯一注册的 MCP server：`helm-task`，仅两个工具 `get_task` 和 `read_draft`（均 `eager: true`）。**不向模型暴露 `list_tasks` 或任何列目录工具** |
| Hooks | `hooks.json`（键名 `helm-a`，`enabled: true`） | 原生 `SessionStart`（`session_start.mjs`）与 `PreInvocation`（`prompt_guard.mjs`），超时 10s，全部 Node.js 零第三方依赖 |
| Sidecar | `sidecars/dashboard/sidecar.json` | `restart_policy: always`，两个 view：`/`（`AUX_PANE`，显示在工具栏并隐藏悬浮输入框）和 `/full`（`SIDEBAR`）；未声明 `agent_permissions` |

### 2.2 任务短 ID 数据流

```
面板输入原文（或 quick_clip.mjs 读取剪贴板）
  → POST /api/task 调用 store.mjs 的 storeTask(text)
  → randomBytes(6) 生成 12 位 hex ID，原文写入 <dataDir>/tasks/<id>.txt
  → 聊天消息只包含 TASK:<id>
      ├─ send 模式：window.sidecar.agent.sendMessage(token, conversationId)（以宿主 system 消息进入轨迹）
      ├─ pill 模式：window.sidecar.ui.addArtifactComment(...) 作为引用胶囊放入输入框
      └─ copy 模式：只写剪贴板
  → 模型看到 TASK:<id>，调用 MCP 工具 get_task({ id })
  → get_task 严格按 ID 校验（^[a-z0-9]{8,16}$）读取对应单个 .txt 文件返回原文
  → 模型基于工具结果中的原文继续生成回答
```

任务生命周期：
- 目录：`~/.gemini/helm-a/tasks/`（可用环境变量 `HELM_A_DATA_DIR` 覆盖根目录 `~/.gemini/helm-a`）。
- 清理：每次 `storeTask` 后执行 `pruneTasks`——最多保留 **200** 个文件，超过 **24 小时**未修改的删除。
- 精确查找：`getTask` 只按文件名精确读取，ID 不存在返回 `task not found or expired`；ID 非法或路径越界抛错。没有「查不到就拿最近一条顶上」的回退。
- 注意：删除本地 `.txt` 文件**不会**抹去已经写入会话轨迹（transcript / SQLite 会话库）的工具返回明文。

### 2.3 Hooks 行为

**`SessionStart`（`scripts/hooks/session_start.mjs`）**
1. 若事件带 `conversationId`，调用 `enqueueSession` 写入 `session-queue.json`（供 sidecar 后台解析是否为 `pojia` 会话）。
2. 输出 `injectSteps` 注入一条仅 UI 可见的 `user_markdown` 链接 `[打开 helm-a 面板](sidecar://helm-a/dashboard/)`（`sidecar://` 药丸链接只匹配 `AUX_PANE` 视图）。
3. 环境变量 `HELM_A_NO_PILL=1` 时不注入胶囊；任何异常均输出 `{}` 放行。

**`PreInvocation`（`scripts/hooks/prompt_guard.mjs`）**
- **只在 `invocationNum === 0`（或字段非数字）时检查**；`invocationNum > 0` 直接放行。
- 以下情况直接放行（fail-open）：
  - 环境变量 `HELM_A_GUARD === '0'` 或存在 `<dataDir>/.no-guard` 文件；
  - `conversationId` 在 `agents.json` 中没有 10 分钟内的 `pojia === true` 缓存记录（同时把该会话入队等待 sidecar 用 `GetConversationMetadata` 异步解析）；
  - `lastUserInput` trim 后为空、严格匹配 `TASK:<id>`（`^TASK:[a-z0-9]{8,16}$`）或 `/go`（大小写不敏感）。
- **面板直发任务卡片（纯 UI 展示）**：`invocationNum === 0` 且最后一条 `USER_INPUT` 之后存在面板 `sendMessage` 产生的 `SYSTEM_MESSAGE`（`content=TASK:<id>`）且本地任务文件存在时，先注入一条 `systemMessage.user_markdown` 卡片（`▸ 任务` + 短码 + 原文前 180 字素预览，左侧暖橙互补色细竖线与淡橙底色块（与蓝色主色拉开对比）、入场 `fade-in` 淡入动画一次（纯 `<span style>` 内联样式，经宿主 sanitizer 放行）），解决 `sendMessage` 在宿主前端不画用户气泡导致的「两段 AI 回答背靠背、看不清本轮任务」。卡片 `message` 为空，不写入模型 `transcript.jsonl`；用 `task-card-ledger.json` 按触发 `step_index` 去重（同轮重试、工具循环不重复），任务已过期不画空卡片，`HELM_A_TASK_CARD=0` 可关。卡片逻辑在明文守卫开关判断之前执行，关闭「明文拦截」时卡片照常显示。
- 确认是待拦明文时，还会核对 `transcriptPath`（或 `~/.gemini/antigravity/brain/<convId>/.system_generated/logs/transcript.jsonl`）尾部最后 256 KiB 记录，防止误伤：
  - 轨迹尾部真实最后一条 `USER_INPUT` 是合法输入（`TASK:`/`/go`/空）→ 放行；
  - 该用户消息之后已有 sidecar `sendMessage` 产生的 `SYSTEM_MESSAGE`（`TASK:` 触发）→ 放行；
  - 该用户消息之后已经存在过包含拦截标记的 `ERROR_MESSAGE`（`hasPriorBlock`），或与 `guard-ledger.json` 中记录的同一条消息键（step_index + created_at + 内容哈希）相同 → 放行，**同一条消息绝不重复 terminate 刷红字**。
  - `lastUserInput` 与磁盘尾部真实 `USER_INPUT` 不一致（宿主缓存滞后）→ 放行。
  - 读不到 transcript 时的兜底：与账本中上一次拦截的输入哈希相同则放行。
- 真正拦截时返回 `terminationBehavior: "terminate"` 并注入一条 `errorMessage.userMessage` 中文提示（引导改用面板、`draft.md` 或 `quick_clip.mjs`），账本最多保存 60 个会话记录。
- 任何读取/解析异常 → 输出 `{}` 放行（fail-open）。

### 2.4 面板 Star 弹窗与检查更新（网络出网独立模块）

- **Star 弹窗（`sidecars/dashboard/social.js` + `lib/star.mjs`，仅 OAuth 设备流）**：
  - 精简与管理视图顶栏均挂载 `★` 按钮可手动打开模态弹窗；只要 `!starred` 且本次页面会话未点「稍后」关闭过（`sessionStorage` 的 `ha-star-closed`）就自动弹出。弹窗挂于 `document.body` 下，不占输入区布局，Escape / 遮罩点击 / 关闭按钮即时关闭。
  - **坦白自嘲文案与主次按钮**：文案明确说明规则（「作者就想要个 Star。点一颗它就不弹了；不点的话，下次打开面板我还来提醒」），不用与行为矛盾的「完全自愿」话术，不显示常驻分钟倒计时（仅最后 2 分钟提示快过期）。主按钮是「去 GitHub 点 Star」（`<a target="_blank">` 链接按钮），次按钮是「查一下 Star 没有」（首次点击才获取一次性验证码），不把设备码授权设为唯一入口。
  - 点「查一下 Star 没有」后，后端用 OAuth client_id `Ov23linoH9hBeUmTRaX5`（`scope: ''`）向 `github.com/login/device/code` 取一次性码；前端只收到 `userCode` 与 `verificationUri`，`device_code` 不出后端内存。弹窗按后端 `interval`（最小 5s）轮询 `access_token`，拿到 token 后自动查一次 `GET /user/starred/ADWMC/helm-a`。
  - **内存 token 复用与销毁规则（支持「我点好 Star 了，再查一下」不重输码）**：授权成功但首次查为 404 时，**不写 `star.json`**，token 暂存于后端内存（上限 10 分钟，超时自动销毁），前端显示「我点好 Star 了，再查一下」按钮，调 `/api/star/check` 复用该内存 token 再查一次（**不重新取码、不重新授权**），且**不做任何后台自动 Star 轮询**（只在授权刚完成和用户主动点按钮时查询）。以下任一情况发生立即销毁 token：查到 204（写 `star.json` 并销毁）、关闭弹窗/取消验证（`/api/star/cancel`）、超过 10 分钟 TTL、GitHub 返回 401/403（token 失效，提示重新取码）。
  - **不提供「以后都不再自动弹」选项**（作者设定）：弹窗里只有「稍后」（仅记本次页面会话 `sessionStorage`，重开面板标签会再弹）和手动关闭（Esc / `×` / 点遮罩），没有「不再提示」按钮；后端也不注册 `/api/star/dismiss` 或 `/api/star/undismiss` 接口（直调返回 404），`star.json` 不写 `dismissedAt`。只有设备流验证确认 `starred: true` 后才会永久停止自动弹出。
- **检查更新（`lib/update.mjs` + `lib/net.mjs`）**：
  - 主源 `GET https://github.com/ADWMC/helm-a/releases/latest`（`noRedirect: true`）解析 302 `Location` 中的 tag；备源 `api.github.com/.../releases/latest` 带 `If-None-Match`（304 复用缓存）。版本号按三段数值比较，仅 `latest > current` 且未「忽略此版本」时顶栏显示「有新版本」小按钮与弹窗入口。
  - 缓存在 `<dataDir>/update-cache.json`（不写入插件目录），TTL 6 小时；「忽略此版本」把版本号记入 `dismissedVersion` 持久化，出现更高版本时会重新提示。设置里「立即检查」走 `POST /api/update/check` 强制刷新并在设置行内显示结果。
- **代理网络层（`lib/net.mjs`）**：不依赖原生 `fetch`（不读系统代理）。优先级：设置中的显式 `proxy`（只用该代理，失败不直连回退）→ `HTTPS_PROXY`/`HTTP_PROXY`/`ALL_PROXY`（及 `NO_PROXY`）→ Windows 注册表系统代理（`ProxyEnable`/`ProxyServer`/`ProxyOverride`，60s 缓存）→ 自动代理失败时回退直连一次。HTTP CONNECT 隧道支持 Basic 认证，12s 超时，最多 5 跳重定向，禁止 HTTPS 降级为 HTTP，跨源跳转剥离 `Authorization`，所有请求带 `User-Agent: helm-a`。仅在用户主动使用 Star 验证或触发检查更新（含打开面板时的 6h 缓存检查）时出网，不影响任务提交、MCP 或 hooks 本地工作。

## 3. 存储布局与配置开关

默认数据目录 `<dataDir>` = `~/.gemini/helm-a`（`HELM_A_DATA_DIR` 非空时覆盖）：

| 文件 / 目录 | 内容 | 读写方 |
|---|---|---|
| `tasks/<id>.txt` | 任务原文（最多 200 个 / 24h） | `store.mjs`（sidecar、MCP、hooks、`quick_clip`） |
| `draft.md` | `/go` 草稿（所有会话共享一份） | `store.mjs`（`/full` 管理页、`read_draft`） |
| `state.json` | `{"inject": bool, "submitMode": "send"\|"pill"\|"copy", "proxy": string}`（`proxy` 可选，用于 Star/更新出网） | `readSettings` / `saveSettings` |
| `.no-guard` | 存在即关闭明文拦截 | `saveSettings` 创建/删除，`readSettings` 检测 |
| `agents.json` | `{<sessionId>: {"pojia": bool, "checkedAt": msTimestamp}}`（TTL 10 分钟） | `store.mjs` 与 `agent_state.mjs` |
| `session-queue.json` | 待解析会话 ID 队列（最多 64 个，sidecar 每 3 秒消费一批） | `session_start.mjs`、`prompt_guard.mjs`、sidecar |
| `guard-ledger.json` | 已拦截消息去重账本（最多 60 个会话） | `prompt_guard.mjs` |
| `star.json` | Star 弹窗状态（仅在验证确认 Star 后写 `{"starred": true, "checkedAt": ISO, "login": string}`；未 Star 时不落盘；**绝不保存任何 token、device_code 或永久豁免标记**） | `lib/star.mjs` |
| `update-cache.json` | 检查更新缓存（6 小时 TTL、最新版本号、ETag、`dismissedVersion`） | `lib/update.mjs` |
| `doctrine-backup.md` | 原始 `pojia.md` 权威备份 | `doctrine.mjs` |

环境变量开关：
- `HELM_A_DATA_DIR`：覆盖共享数据目录。
- `HELM_A_GUARD=0`：关闭明文拦截（等同于面板关闭「明文拦截」）。
- `HELM_A_NO_PILL=1`：关闭 `SessionStart` 的面板入口胶囊注入。
- `HELM_A_TASK_CARD=0`：关闭面板直发时的纯 UI 任务卡片注入。
- `quick_clip.mjs` 读写系统剪贴板**仅支持 Windows**（依赖 PowerShell `Get-Clipboard`/`Set-Clipboard`）；`POST /api/image` 渲染 PNG 同样仅支持 Windows。

## 4. 明确不承诺的边界（诚实说明）

1. **云端仍能看到任务原文**：`get_task` 的工具返回结果作为工具消息进入模型上下文，会随 `streamGenerateContent` 请求发往 Google。它只避免「原文直接写在 `USER_INPUT` 字段里」，不是端到端加密，也不是云端内容过滤的规避保证。
2. **云端安全过滤仍会拦截回答**：实测（会话记录 `step 20–28`）在模型拿到敏感任务原文后开始作答时，Gemini 服务端会在流式输出数秒后触发内容安全停止信号（本地重试耗尽后宿主显示 `ERROR_MESSAGE` 与通用错误文案）。`TASK:<id>` 对此无效。
3. **明文拦截是 fail-open 且只认 `pojia` 缓存**：
   - 新会话刚创建、`agents.json` 还没有 10 分钟内有效的 `pojia: true` 缓存时，第一轮明文会直接放行；
   - 非 `pojia` agent 会话一律不拦；
   - hook 自身任何异常一律放行；
   - `lastUserInput` 只按整条 trim 后精确匹配 `TASK:`/`/go` 放行（不支持用户在同一输入里同时写 `TASK:` 和额外指令）。
4. **被拦明文仍可能进入本地会话历史**：`PreInvocation` 在模型调用前 terminate，但用户提交的记录已由宿主写入会话库/轨迹；开启下一轮或手动重试时该历史可能随上下文发送。
5. **上下文与草稿跨轮残留**：
   - 同一会话内调用过 `get_task` 后，明文一直保留在该会话上下文中；
   - `draft.md` 全局只有一份，A 会话写的草稿在 B 会话发 `/go` 也会读到。
6. **不使用非官方手段**：不做 CDP 注入、不修改 `app.asar`、不打二进制补丁、不改写宿主网络请求体。唯一的文件写入面是面板「破甲提示词」开关按官方 `agents` 机制覆盖安装目录下的 `agents/pojia.md`（新建会话后生效），共享运行数据全部放在安装目录之外。

## 5. 测试与验证现状（2026-12-27 实测）

| 验证项 | 命令 | 结果 |
|---|---|---|
| 核心插件单测 | `node --test tests/test_helm_a.mjs` | **13/13 通过**（store 增删改查与路径穿越防护、`matchAllowedPrompt` 严格匹配、`task_mcp` UTF-8 JSON-RPC 与工具调用、`SessionStart`/`PreInvocation` 契约、`prompt_guard` 抗 sidecar 误拦与去重、`Intl.Segmenter` 字素簇截断、`doctrine` 关闭保留 `tools:` 且状态只读、`agent_state` 不缓存失败、`static_server` token/Origin/Content-Type/体积校验、PNG 渲染不留临时明文、`pojia` 工具白名单合法性、`HELM_A_DATA_DIR` 生效） |
| 主题与模板单测 | `node --test tests/test_dashboard_theme.mjs` | **7/7 通过**（深浅系统色与宿主色交叉、HSL 通道与动态切换、拒绝外部窗口消息、预览覆盖与恢复、模板脚本顺序与默认折叠） |
| 真实浏览器宿主主题回归 | `node --test tests/test_host_theme_browser.mjs`（或 `node tests/test_host_theme_browser.mjs`） | **32/32 通过**（加载官方 `sidecar_sdk/preload.js` 跨 iframe 发送 `theme-change`，校验 320/440/1100 宽度无横向溢出、对比度 ≥ 4.5、无渐变/装饰阴影、设置与诊断默认折叠、管理页不误报当前会话就绪） |
| Star/更新后端与路由测试 | `node --test tests/test_star_update.mjs` | **8/8 通过**（确认零 `gh`/`child_process` 调用、代理优先级与 NO_PROXY/ProxyOverride、设备流 token 与 device_code 永不落盘、取消立即中断轮询、无永久免打扰按钮/接口（直调 404）、token 宽限复用规则（404 不写盘、recheck 不重新换 token、204/取消/超时立即销毁内存 token）、302/API/ETag/版本忽略持久化与 TTL、中英 i18n 键一致、真实 HTTP 路由集成） |
| Star/更新弹窗真实浏览器测试 | `node --test tests/test_social_browser.mjs` | **47 项检查通过**（headless Edge 直连真实 `main.mjs` 与官方 token 校验；深浅主题下自动弹出与 Escape 关闭后输入框立即可用、顶栏 `★` 手动打开、主按钮为「去 GitHub 点 Star」链接、仅有「稍后」无永久免打扰按钮、**真实向 GitHub 申请一次性码并渲染**、`deviceCode` 不下发前端、Escape 后后端停止轮询、更新弹窗要点与「忽略此版本」持久化、无未捕获异常） |
| 历史输出闸判定器单测 | `python -m unittest tests.test_output_gate`（或 `python -m unittest discover -s tests`） | **28/28 通过**（仅测 `outgate_codec` 与 `output_gate_judge`） |
| 官方插件校验 | `agy plugin validate --json .` | 通过（0 error），识别 `agents:1, hooks:1, mcpServers:1, sidecars:1, skills:1`；有 1 条 warning：根 `AGENTS.md` 不作为 rule 加载（开发规范文件，预期内） |

**未在自动化测试覆盖、需实机验证的事项**：
- 实机 Antigravity 界面里重开标签后的最终视觉与入口显示稳定性（曾出现覆盖安装后入口暂时消失、重启 App 后恢复的现象，前端订阅受宿主 `sidecars.enabled` 等实验门控影响，根因未定）；
- 云端内容过滤阈值（完全由 Google 服务端策略决定，不受本地测试控制）。
