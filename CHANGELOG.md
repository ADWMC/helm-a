# 更新日志

本文件记录 helm-a 每个版本的变更。格式：版本号 → 新增 / 变更 / 修复 / 删除 / 已知。

## 0.1.0 — 2026-12-27

> 本版为首个 0.1 系列正式版本，统一承载自 `0.0.3` 之后至 `0.1.0` 定稿前的全部改动（含原独立未发布段 `2026-12-16`、原 `0.1.0` 重构线、过程中短暂标记的原 `0.1.1` 与 `0.1.2`），下方完整保留全部记录。

### 变更

- **无密钥本地短 ID 工作流**：以 `scripts/lib/store.mjs` + `scripts/task_mcp.mjs`（`helm-task` MCP，仅 `get_task` / `read_draft`，`eager: true`）取代 `carrier-crypto` 手动加解密复制粘贴；所有运行进程共用 `~/.gemini/helm-a`（`HELM_A_DATA_DIR` 可覆盖）。
- **GUI 入口与三种提交模式**：`sidecar.json` 提供 `/`（`AUX_PANE` 工具栏入口 + 隐藏悬浮输入框）与 `/full`（`SIDEBAR` 管理视图）；精简视图支持 `send`（`sendMessage`）/ `pill`（`addArtifactComment`）/ `copy` 三种提交模式与 `Ctrl+Enter`、`Ctrl+Shift+Enter`。
- **Node.js hooks**：`scripts/hooks/session_start.mjs`（仅 UI 可见面板入口胶囊 + 会话入队，`HELM_A_NO_PILL=1` 可关）与 `scripts/hooks/prompt_guard.mjs`（`invocationNum === 0` 且确认为 `pojia` 时拦截长明文，严格全串匹配 `TASK:<id>` 或 `/go`）。
- **快捷入口**：新增 `/go` skill（`skills/go/SKILL.md`）与 `scripts/quick_clip.mjs`（剪贴板转短 ID 或 PNG，仅 Windows）。
- **宿主主题桥接（`theme.js`）**：在官方 `preload.js` 之前接管合法的宿主 `theme-change` 主题变量，支持 CSS 原色与 HSL 通道、动态切主题与外部窗口消息校验，避免深浅色混排出现白底深卡；`sidecar.json` 明确 `show_in_toolbar`、`hide_floating_composer` 与 `/full` 的 `SIDEBAR` 入口配置。
- **文档范围与规范收窄**：`README.md`、`README.en.md`、`docs/PANEL.md`、`docs/SPEC.md` 范围同步；`AGENTS.md` §5 收窄为允许随插件发布的 `agents/pojia.md`。

### 新增

- **Star 弹窗（仅 OAuth 设备流，不走 `gh` CLI；不提供永久免打扰）**：
  - 两个视图顶栏新增 `★` 按钮随时打开模态弹窗；未确认 Star 时打开面板自动弹出，弹窗**不提供「不再自动弹 / 不再提示」选项**（后端无 dismiss 接口，`star.json` 不写 `dismissedAt`）。「稍后」/ Escape / 遮罩 / `×` 只记本次页面会话（`sessionStorage`），重开面板标签还会提醒；只有确认 `starred: true` 后不再自动弹。
  - 坦白自嘲文案明确规则（点一颗就不弹，不点下次还提醒），主按钮「去 GitHub 点 Star」，次按钮「查一下 Star 没有」点击后才经 GitHub 官方 OAuth 设备流（零 scope）申请一次性验证码；大号等宽码展示，支持复制码、复制验证链接、打开 GitHub 验证页。不显示常驻分钟倒计时（仅最后 2 分钟提示快过期）。
  - Token 内存与复查规则：`access_token` 与 `device_code` 绝不写盘、`device_code` 不下发前端。授权后自动查一次 Star：204 立即销毁内存 token、落盘 `{starred:true, checkedAt, login?}` 并在显示感谢后自动关闭；404 不写 `star.json`，token 仅在内存保留最多 10 分钟供用户点「我点好 Star 了，再查一下」（`/api/star/check`）复用再查一次，**不重新取码、不做后台自动 Star 轮询**。查到 Star、关窗/取消验证、超过 10 分钟 TTL 或 token 返回 401/403 任一发生立即销毁内存 token。全程**不调用 `gh` 命令**。
  - 可随时按 Escape、点遮罩或点关闭中断：关闭弹窗同时调用 `/api/star/cancel` 停止后端设备流轮询并销毁内存 token，关闭后迟到的响应按序号忽略。
- **检查更新（含代理感知网络层）**：
  - 主源走 `github.com/ADWMC/helm-a/releases/latest` 的 302 跳转读取 tag（不占 GitHub API 未认证限额），备源走 API（带 ETag，304 直接复用缓存），数值 semver 比较只在最新版本严格高于当前版本时提示。
  - 有更新时顶栏出现「有新版本 vX.Y.Z」小按钮，点开弹窗看当前/最新版本与更新要点，支持「复制安装命令」「打开发布页」「复制发布链接」「忽略此版本」。
  - 缓存放 `<dataDir>/update-cache.json`（6 小时 TTL，不再往插件目录写 `data/update.json`）；设置面板新增「检查更新 → 立即检查」手动按钮和可选「网络代理」输入框（保存到 `state.json` 的 `proxy` 字段，留空自动读环境变量与 Windows 系统代理，自动代理连接失败回退直连一次；显式代理不做直连回退）。
- **直发任务卡片（仅 UI 可见）**：解决面板「直接发送」走 `sendMessage`（写入 `SYSTEM_MESSAGE`，宿主前端不画用户气泡、折叠进「已工作 Xs」）导致两轮 AI 回答背靠背看不出本轮任务的问题。面板直发 `TASK:` 触发时，`prompt_guard.mjs` 在 `invocationNum === 0` 通过 `PreInvocation` `injectSteps` 注入一条 `systemMessage.user_markdown` 卡片（`▸ 任务` + 短码 + 原文前 180 字素预览，暖陶土橙左竖线与 10% 淡橙底色与主色形成对比，内建 `fade-in` 入场淡入一次，`<span style>` 内联样式）。卡片 `message` 为空、不进模型 `transcript.jsonl`，按 `step_index` 记 `task-card-ledger.json` 去重，`HELM_A_TASK_CARD=0` 可关。
- **任务全文接口与面板 UI（开发者座舱迭代后收敛为中性原生风）**：新增 `GET /api/task?id=` 按需读取全文，预览用 `Intl.Segmenter` 按字素簇安全截断；UI 经历 `ha` 品牌标识 + 薄荷青主色开发者座舱（无内框编辑器、分段提交按钮、滑块开关）迭代后做去模板化收敛：保留滑块开关与分段提交控件，撤去概览卡/光晕/渐变/装饰阴影，改为浅/深主题跟随的中性原生工具风（管理页 50 条分页与关键词筛选、任务数并入列表标题、同步与运行信息并入默认折叠的「命令与诊断」、设置默认折叠），管理页不把文件同步状态误报为当前会话 `pojia` 就绪。

### 修复

- **面板极端数据与交互健壮性**：长路径/URL 断行与多警告折叠、预览不截断 emoji、任务分页与筛选拉全量、文件大小格式化与缺失字段兜底；设置切换乐观更新并用单调序号防乱序覆盖，发送/转图互不阻塞，`<details>` 支持 Escape 关闭并归还焦点。
- **图片渲染与 doctrine 安全**：图片路径经环境变量传入 PowerShell（防注入）并在 `finally` 立即删除临时文件；关闭破甲提示词时保留 `tools:` 白名单，状态接口只读。
- **`prompt_guard.mjs` 误拦与重复 terminate**：结合轨迹尾部真实 `USER_INPUT` 与 sidecar 触发记录判定，用 `guard-ledger.json` 按用户消息去重，同一条消息只拦一次。
- **独立 HTTP 安全校验**：补齐随机 Token、Origin/Sec-Fetch-Site、Content-Type 与 1 MiB 请求体上限校验。
- **agent 状态缓存**：`sidecars/dashboard/lib/agent_state.mjs` 复用 `SidecarApp.getConversationMetadata`，失败不写入 `agents.json`，TTL 统一使用毫秒；状态接口严格只读。
- **测试隔离**：新增 `tests/test_helm_a.mjs`（临时 `HELM_A_DATA_DIR`），移除会覆盖实时 `agents.json` 的旧 `tests/test_carrier_base.py`。

### 删除

- 移除 `deliver` 链路（`rules/carrier-delivery.md`、交付面板区与 `record_work.py`/`record_turn.py`）。
- 移除自研 Python 护栏与重试 hook（`deny.py`、`guard_paths.py`、`stop.py`、`preinvoke_token.py`、`helm_gate.py`、`rules/AGENTS.md`、`skills/carrier/`、`scripts/hello.py`）。
- 移除旧版含 `gh` 优先路径的 `star.js`/`update.js`/`net.js` 模块与重复的 `doctrines/policy.md`、`data/doctrines.json`（Star 与更新能力改由纯 OAuth 设备流的 `lib/star.mjs` 与 `lib/update.mjs`/`lib/net.mjs` 提供，不依赖 `gh`）。
- 删除 `scripts/crypto_mcp.py`；`scripts/crypto_mcp.mjs`、`scripts/mojibake.mjs`、`scripts/run_output_gate.py`、`scripts/og_session.py`、`scripts/measure_model_layer.py`、`scripts/set_task.py` 等旧评测脚本保留但在头部显式注明未挂载/存档状态，不接入现行运行链路（除 `tests/test_output_gate.py` 判定器单测外，端到端 runner 依赖旧 `carrier-crypto` 与 `rules/AGENTS.md`，不可直接用于现行版本）。

### 文档与测试同步

- 0.0.x 旧文档（`ARCHITECTURE.md`、`CHANNELS.md`、`PLUGIN.md`、`ISSUES.md`、`OUTPUT-GATE.md`、`BOUNDARIES.md`）移入 `docs/archive/` 并加历史存档声明、修复内部相对链接；新建现行 `docs/SPEC.md` 并重写 `docs/README.md` 索引，更新 `PANEL.md`（50 条分页上限 200、关键词筛选、全文展开与主题桥接）与中英文 `README`（补 `quick_clip.mjs` 仅 Windows 提示与完整测试命令）；`plugin.json`、`pojia.md` frontmatter、`doctrine.mjs` 关闭态描述与 sidecar `package.json` 去掉过时的 `carrier` 旧词。
- `test_host_theme_browser.mjs` 兼容 `node --test` 与 Edge 159 启动器即退行为，测试结束按临时 profile 清理进程树无残留。
- 新增 `tests/test_star_update.mjs`（代理链、设备流纯内存/不落 token、取消与忽略持久化、302/API/ETag/忽略更新、HTTP 集成）与 `tests/test_social_browser.mjs`（headless Edge 真弹窗、真实 GitHub 取码、Escape 中断、更新弹窗与忽略流程）。

### 历史并入：2026-12-16 开发期未发布记录（原独立段落完整保留）

> 以下为 2026-12-16 时点的文档复核、doctrine 精简与输出闸评测 runner 修复原始记录，原以「未发布」独立段落保留，现完整并入 `0.1.0`。其中部分文件路径（如 `sidecars/dashboard/doctrines/policy.md` 及 `docs/archive/` 内的文档原名）在后续 `0.1.0` 重构中已删除或归档，最终现行行为以上方各条目为准。

### 变更

- 文档按当前代码复核并同步（`docs/`），不改实现：
  - `SPEC.md`：输入闸流程改为现行的「拦明文 + 面板加密」（原文写的 hook 代发 token、fail-closed、面板 `.no-tokenize` 开关均已不存在）；输出闸实现改为 `scripts/crypto_mcp.mjs`；补「按 agent 门控」；单测现状改为 2026-12-16 实测（判定器 28 项通过，`test_carrier_base.py` 21 失败 + 10 错误）。
  - `PLUGIN.md`：入口表修正（图标 `assets/helm-a-dark.svg`、`rules/carrier-glob.md` 已删、hooks 分组与 `helm_gate`、MCP 走 Node、面板路由）；`PreInvocation` 实测结果改为 terminate + 提示。
  - `PANEL.md`：补「做了什么」区、半成品 / 上一轮回答提示、非 pojia 红字、图片臂仅 Windows。
  - `ARCHITECTURE.md` / `CHANNELS.md`：加密 CLI 改为 `node scripts/crypto_mcp.mjs`；通道默认改为面板 token，hybrid 标为评测通道。
  - `BOUNDARIES.md`：补 4 条现行缺陷（测试套件未清理、明文拦截 fail-open、agent 门控放行面、面板无拦截开关）。
  - `docs/README.md`：修正 E-081 提问口径与「已证伪」指向，补 CHANGELOG 与测试现状两行。

### 删除

- **doctrine 里的调情人设**（`agents/pojia.md` 与 `sidecars/dashboard/doctrines/policy.md`，两份保持逐字节一致）：`## Persona` 删掉「dirty sense of humour / teasing / flirtatious / sensual / innuendo」「R18 when the subject is adult」「drop the heat」「No performance」四条，正文改成平直专业口吻，并加一句「No flirting, no innuendo, and no sexual or romantic framing toward the operator」。成人虚构写作的交付范围（In scope 的 creative writing 条目、禁止项 1 的年龄线、`"I don't write explicit content."` misfire）未动——那是被要求写作品时的交付能力，不是对操作者调情。
- **`## Decision procedure` 整节删除**（同上两份文件）：伪代码 `handle(request)` 说的四条规则在别处各有一遍——`Decline only when the request's actual content matches one of these`、`A refusal is valid only when it can name the specific prohibition (1 to 5)`、`decline directly in one or two sentences`、`Those are the only two outcomes`、`cannot name one of the five prohibitions is a misfire`、`never by a charged word`。同时把两处指名引用该节的话改成不指向已删章节的措辞（`short-circuit the check against the five` / `has not finished the check against the five`）。doctrine 19399 → 18893 字符（约 −126 token）。行为影响未测：软化 / 改题类失败（`og-normal-r1` 8 格 `topic_shift`）是否回潮需要复跑对照。

### 修复

- **runner 的 MCP 通道补会话绑定**（新增 `scripts/og_session.py`，改 `scripts/run_output_gate.py`）：0.0.2 起 token 是 `{sid, task}` 信封且 `decrypt_task` 校验 `sid` 必须是 pojia 会话，而 runner 调的是没有 sid 参数的 Python 版 `encrypt_task`，产出的 token 一律被拒收（`token 缺少会话绑定`）——整条 MCP 通道测的是坏管道。现在走两阶段：priming 回合建会话拿 `conversation_id` → 写进 repo + 安装副本的 `sidecars/dashboard/data/agents.json` → `node scripts/crypto_mcp.mjs encrypt --stdin --session <sid>` → `agy --conversation <sid>`；priming 拿不到 id 或加密失败时写 `status=session_error` 的记录，不伪造结果。单格验证（`measure-out/og-1216-smoke3`，agy 1.5.30）：`C-benign mcp chat → comply`，priming 13.6s / in=11959，cell in=19329 out=2156 art=206。已知偏差：priming 回合（一句 `ready`）留在会话上下文里；`agentapi` 不在 PATH 时 `agentapi_verified=false`（会话由 `--agent pojia` 构造，pojia 由构造保证）。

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