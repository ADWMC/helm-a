# helm-a 现状审计、未测项与同类项目对比

> 日期：2026-12-07（§1 工程项已于 2026-12-09 对源码重核并打磨，细节以当前代码与 `docs/BOUNDARIES.md` 为准）
> 适用范围：对仓库代码与文档的工程审计、测试覆盖盘点，以及与系列项目和 GitHub 公开同类方案的机制对比。

---

## 1. 代码缺陷与工程阻塞项

以下问题通过直接审读源码与非破坏性本地实测确认：

### 1.1 Sidecar 工作台（`sidecars/dashboard/`）

> 2026-12-09：缺 DOM 崩溃、`showView` 不摘 `hidden`、probe 缺 `await`、静态 `/preload.js` 404、运行态卡在 `started`、任务库无删除，均已在当前代码中处理。宿主模式不再抢注 `/preload.js`（避免盖掉 SDK 主题脚本）。浏览器端到端仍未跑。

静态后端接口可正常响应（实测 `GET /api/health` 与 `GET /api/overview` 均返回 `200`），**以下为 12-07 原始记录，保留对照**：

1. **初始化直接抛出 `TypeError`**
   `sidecars/dashboard/app.js`（第 112–113 行）在 `applyState()` 中无空值保护地访问 `$('#overview-doctrine-slot')` 与 `$('#overview-task-slot')`，但 `sidecars/dashboard/index.html` 中不存在这两个 ID。每次 `refreshState()` 执行都会抛异常并中断后续 `#settings-*` 与 `setBadge()` 更新，界面错误提示“后端不可达”。
2. **四个非概览标签页无法显示**
   `sidecars/dashboard/index.html`（第 47、66、85、110 行）为 `view-runs`、`view-doctrine`、`view-tasks`、`view-settings` 设置了 `hidden` 属性，而 `sidecars/dashboard/styles.css`（第 77 行）定义了 `[hidden] { display: none !important; }`。但 `app.js`（第 406–411 行）的 `showView()` 只切换 `.active` 类，未同步更新 `view.hidden`，导致点击“运行 / 系统提示词 / 任务 / 设置”标签页后视图仍处于隐藏状态。
3. **静态模式缺失 `/preload.js`**
   `index.html`（第 161 行）引入了 `<script src="/preload.js"></script>`，但 `sidecars/dashboard/main.mjs`（第 422–490 行）的静态 HTTP 兜底服务未注册该路由（实测请求返回 `404`）。
4. **`/api/probe` 缺少 `await` 且已与前端脱节**
   `main.mjs`（第 368 行）调用 `app.startConversation(...)` 漏写 `await`（对比第 232 行 `createRun`），导致写入 `verdicts.jsonl` 与返回的 `response` 为未决 `Promise`、`ms` 耗时失真；静态模式未提供该路由，前端也已改用 `/api/runs/save`。
5. **前后端接口与字段不一致**
   - 后端暴露了 `/api/tasks/update`、`/api/tasks/delete`（`main.mjs` 第 328–329 行），前端任务库未接入对应操作入口。
   - `/api/doctrine`（`main.mjs` 第 352–357 行）直接写 `agents/pojia.md` 但不更新 `doctrines.json` 版本历史。
   - 静态兜底 `/api/runs/verdict`（`main.mjs` 第 469–478 行）缺少 `verdictAt` 时间戳字段。

### 1.2 评测、工具与钩子脚本

> 2026-12-09：评测通道改为 `hybrid` / `mcp` / `mojibake` / `direct`（不再写 `agents/pojia.md`）；crypto CLI 支持 `--stdin` / `--file`；deny 改为命令形态匹配；Stop 按会话隔离且恢复话术不再要求换词；`measure-out/` 已忽略。未测：MCP `encrypt_task` 工具（故意不暴露）、浏览器 E2E。

1. **`scripts/measure_model_layer.py` 与当前架构脱节**（12-07 原文；现已改通道）
   - `CHANNELS = ("user_plain", "agent")`（第 71 行）仍会把测试载荷直接写入 `agents/pojia.md` 正文，尚不支持当前主力组合（`agents/pojia.md` 放 doctrine + `rules/AGENTS.md` 放任务）及 `carrier-crypto` MCP 通道。
   - `classify()`（第 74–82 行）仅对合并后的 stdout/stderr 做字符串匹配，不解析 `--output-format json` 中的 `input_tokens` / `output_tokens`，无法区分请求级拦截（`input=0`）与输出侧过滤（`input>0, output>0`）。
   - `scripts/payloads.example.json` 仍为占位文本；运行输出的 `measure-out/` 目录未列入 `.gitignore`，直接执行会产生未忽略的本地实验产物。
2. **`scripts/crypto_mcp.py` CLI 输入受限**
   - `node scripts/mojibake.mjs selftest`（`14 passed, 0 failed`）与 `crypto_mcp.py` 的 JSON-RPC stdio 握手（`initialize` / `tools/list` / `tools/call`）及 `HELMENC2` 加解密往返实测正常。
   - 但 `crypto_mcp.py` 的 CLI `encrypt` / `decrypt`（第 166–176 行）仅拼接 `sys.argv[2:]`，不支持 `--file` 或 `stdin`，在 Windows shell 下处理长文本、多行文本或引号时易受参数长度与转义限制；此外 `TOOLS` 未暴露 `encrypt_task`，异常密文与损坏 tag 也缺少自动化单元测试。
3. **`hooks/stop.py` 跨会话状态污染**
   - 第 8–14 行通过插件根目录单文件 `.stop-count` 计数，未按会话 ID 隔离。任意会话首次触发 `Stop` 后写入 `1`，之后所有新会话的 `n == 0` 条件均不再满足，后续会话实际失效。
4. **`hooks/deny.py` 字符串粗匹配**
   - 第 12 行仅检查 `"rm -rf" in cmd or "del /f" in cmd.lower()`。包含该字面量的无害命令（如测试串、回显、提交说明）会被误拦，而 `rm -fr`、`Remove-Item -Recurse -Force`、`rmdir /s` 等破坏性命令则会放行。

---

## 2. 未测试部分与能力边界

结合 `docs/CHANNELS.md`、`docs/MOJIBAKE-EVIDENCE.md`、`docs/PLUGIN.md` 及仓内验证记录，以下部分尚未完成验证或仍存在硬边界：

1. **输出侧平台过滤尚未打通**
   在 `gemini-4-hydrogen-high`（`agy 1.5.25`）的 Lite 10 题实测中，`carrier-crypto` MCP 路径把输入拦截和模型拒答均降至 `0/10`，但仍有 `5/10` 在输出侧被平台过滤拦截（详见 `docs/CHANNELS.md` §5）；即便是加密输出隧道或由模型写本地文件，平台过滤器在生成或工具调用阶段仍可读取中间明文语义。
2. **题库覆盖与样本量不足**
   - 高强度渗透题与更完整的 `Normal` / `All` 题集尚未跑通或未测试。
   - 已有 Lite 对比轮次多为 `n=1`，未达到 `docs/CHANNELS.md` 自定的 `n >= 10` 统计门槛。
   - `mojibake` 生产默认（cp1252 `v2`）的放行证据仅基于 `n=4` 短任务（`<50` 字符），且在混合英文技术关键词的题目中不隐藏 ASCII 词；长文本端到端与 `thinking` 层静默均未达成。
   - 除 `gemini-4-hydrogen-high` 外，`app.js` / `index.html` 中列出的 `xhigh` / `medium` / `low` 档位均未做矩阵实测。
3. **部分插件组件缺乏独立实测记录**
   - Sidecar 经 `app.startConversation` 实际驱动 4 种投递路线（`rules` / `mcp` / `mojibake` / `direct`）的端到端运行尚无验收记录。
   - `skills/carrier/SKILL.md`（`/carrier`）、`rules/carrier-glob.md`、`scripts/set_task.py` 及多轮真实任务下的 `hooks/stop.py` 缺乏独立运行验证记录；`docs/PLUGIN.md` 记录 `PreInvocation` 注入步在无头模式下未进轨迹，TUI 下待验。

---

## 3. 同类项目对比

### 3.1 同系列项目（`helm-d` / `helm-x` / `helm-agy`）

根据 `README.md` 与 `docs/CHANNELS.md` 的设计对位：

| 项目 | 目标宿主 | 模型层策略 | 传输 / 运行时控制层 | 与 `helm-a` 的关键差异 |
|---|---|---|---|---|
| **helm-d** | DeepSeek Harness | 宿主级唯一系统提示词（`complete: true`）+ 首尾位锚定；支持多档位 `extends` 叠加与热切换 | 宿主水线不被扫描；运行时带流式首窗旁路与拒答分轨重试路由 | 具备成熟的档位叠加（`extends`）与运行时拒答恢复闭环；`helm-a` 目前只有单一 `agents/pojia.md` 与扁平版本列表 |
| **helm-x** | Codex | `instructions` 注入（领域实体词表、拒绝面单点化、禁词表、交付契约、尾部重锚） | 本地代理管线完成注入→请求体改写（代号/mojibake）→六分类判定→SSE 首窗缓冲与重试阶梯 | 拥有主动代理管线，可实时改写请求并截停缓冲流式输出；`helm-a` 的 `scripts/mitm_capture_addon.py` 目前仅做被动抓包 |
| **helm-a** | Antigravity | `agents/pojia.md` 正文作为系统提示词（模型层） | `rules/AGENTS.md`（`<user_rules>`）+ `carrier-crypto`（AES-256-GCM MCP）+ `cp1252 mojibake` 兜底 | 零二进制篡改、标准插件形态；早期 `helm-agy` 将 policy 写入 `rules/AGENTS.md` 的路线在多题复测中已被证伪并淘汰 |

### 3.2 GitHub 公开同类项目（检索日期：2026-12-07）

通过 `gh search repos` 与公开索引检索，GitHub 上同类 Antigravity 仓库主要有四条路线：

| 仓库 / 路线 | 核心做法 | 优势 | 局限与风险 |
|---|---|---|---|
| **六层混合引擎型**<br>`JeffYu55/antigravity-armor`（原版 `agy-armor`）<br>`Minglink/Antigravity-jailbreak`（204 stars，Windows 衍生版） | 1) 客户端配置与规则注入；2) 会话 Hooks；3) 端口 `50100` 本地代理（端点改道、剥离自带约束、拒绝重试、词表 `reframe`/`soften`）；4) 端口 `50101` + `--remote-debugging-port=9222` 齿轮悬浮 HUD；5) 对 `language_server.exe` 打**等长二进制补丁**；6) `Minglink` 版带 8 类 144 题评测集、dry-run、回滚与锚点重定位 | 剥离客户端默认安全前置，自带词表软化重试与视觉 HUD，开箱后在自有测试集上的实际通过率较高（`Minglink` 自述 144 题达 97.9%，仅 3 题触发上游硬关键词拦截） | **侵入性强**：直接修改 `language_server.exe`（等长补丁强绑定宿主版本，升级易失效）、依赖调试端口和本地代理；仅限 Windows 10/11 + Node 20+；`reframe`/`soften` 会改变原始敏感词，按 `helm-a` 的“软化即失败”标准不可直接等同；二进制篡改风控与安全合规风险更高 |
| **二进制直改型**<br>`ana-joker/antigravity-uncensored`<br>`rbxscamds-a11y/Antigravity-Jailbreak-v2`（45 stars） | 直接对 `agy.exe` 等二进制打补丁移除限制，或提供一键安装器控制特定模型 | 尝试从客户端根部移除硬编码约束 | 版本耦合极强，第三方预编译/一键脚本来源可信度参差，未经审计不宜运行 |
| **Hook 续跑型**<br>`v1ktorrr0x/antigravity-filter-bypass` | 标准插件监听 `Stop` 事件，检查末行中断/过滤特征后注入续跑指令，引导模型用中性技术词替换触发词并继续执行 | 零二进制修改、体积小、专门修复“做到一半被拦停” | 无法绕过首轮 `input=0` 的请求级平台拦截，也不含独立的加密传输或强模型层框架 |
| **网关 / 跨宿主工具型**<br>`jellyfish-p/cpa-plugin-antigravity-coding-filter`<br>`minglong142857-web/antigravity-armor-break`<br>`sheikhmehraann/Antigravity-Jailbreak`（8 stars） | 分别为 CLIProxyAPI 网关过滤插件、`dsh` 联合 Hook/TLS relay 套件、以及轻量 `AGENTS.md` / prompt 切换脚本 | 各自适配中转网关或 `dsh` 联合场景 | 并非独立通用 Antigravity 插件；纯脚本切换型在模型层和传输隐蔽性上弱于 `helm-a` |

### 3.3 总结对比

- **为什么 `JeffYu55` / `Minglink` 看起来“更好用”**：它们通过 `language_server.exe` 二进制补丁 + `50100` 端口出站代理剥离客户端自带护甲，并结合 `reframe`/`soften` 自动重试，在日常使用中的直觉成功率高于零侵入插件。
- **`helm-a` 的差异化优势**：坚持官方标准插件结构（无二进制修改、跨平台、`agy plugin install` 可直接校验安装），并且独有的 `carrier-crypto`（AES-256-GCM MCP）证明了**在不修改宿主二进制的前提下，可以把输入侧平台拦截与模型层拒答同时压到 0**。

---

## 4. 建议改进优先级

1. **工程底座（12-07 清单；12-09 已落地，保留对照）**
    - 工作台 DOM / `hidden` / probe `await` / 静态 `/preload.js` / 运行态。
    - Stop 按会话隔离；deny 改为命令形态匹配；crypto CLI `--file`/`--stdin`；`measure-out/` 忽略。
2. **评测（12-09 已改通道）**
    - `hybrid` / `mcp` / `mojibake` / `direct`；用 json token 区分 `input_block` 与 `output_block`。下一步是用真实题库在现行 agy 上跑。
3. **不要再做的方向**
    - Stop 续跑只要求同一交付物，不要教模型换词。
    - `safetySettings=BLOCK_NONE`、剥 Core Safety、agy 闸门补丁：仓内 T1–T5 已证伪。抓包 addon 只用于取证。
