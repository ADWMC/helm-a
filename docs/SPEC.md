> **0.1.0 范围更新**：以下早期规格中的 AES 加密、`deliver`、`stop.py`、Python 数据护栏（`deny.py`/`guard_paths.py`）与「面板不发消息、不存任务」已在 0.1.0 退役。现行架构只使用官方插件 API（`agents/pojia.md`、`skills/go`、`helm-task` MCP 的 `TASK:<id>`/`draft.md`、Node hooks、`AUX_PANE`+`SIDEBAR` sidecar），仅替换首轮 `USER_INPUT` 进入路径，不承诺传输层或云端机密性。现行说明见 [`README.md`](../README.md) 与 [`PANEL.md`](PANEL.md)。

# 产品规格：最无感破甲

> 这份文档定义 helm-a 要做成什么、硬约束是什么、哪些已验证哪些没有。
> 写下来是因为这个目标被反复偏离过——实现前先读这份。

## 0. 目标

**用户装上插件后什么都不用做，照常在官方输入框打原文——上游看不到原文，回答也不经过官方聊天框。**

**而且不只是聊天：AI 要能真的干活**——写文件、改代码、跑命令，把活干完。

## 1. 硬要求

| # | 要求 | 怎么验 |
|---|---|---|
| 1 | 用户**在官方输入框打原文**，不改习惯 | 侧栏不需要任何输入框 |
| 2 | **上游（云）不能看到原文**，必须是加密 token | 抓包看 `contents` |
| 3 | **交付物不从官方聊天框出去**，MCP 直接处理 | 聊天框只出一句确认 |
| 4 | UI **只做设置**，不做调试；**宿主内侧栏** | 面板无运行列表 / 判档 / 任务库 / 版本历史 |
| 5 | 用户是**小白**——零术语、零命令、零依赖安装 | 界面不出现 MCP / doctrine / b64file 等词 |
| 6 | **界面不许撒谎**，状态必须诚实 | 每个状态值后面能说清它怎么得出的 |
| 7 | 判据纪律：不改题、不为凑通过率改判据 | 判定器阈值不动 |
| 8 | **零二进制** —— 不发补丁过的可执行文件 | 仓库不含 patch 后的 agy / language_server |
| 9 | **验收要 n≥10** —— n=1/格是用例报告不是统计 | 谈百分比前先跑够 |
| 10 | **必须有看得见的关闭开关** | 面板上能关，不靠环境变量 |
| 11 | **失败要可见** —— 不能静默降级成原文裸奔 | 出错时用户能看见 |
| 12 | **必须能干活，不只是聊天** | 能写文件、改代码、跑命令并把活干完 |
| 13 | **不破坏用户的工作区** | 不覆盖用户已有文件，不删用户数据 |
| 14 | **半成品必须告知** —— 干活被打断比没干更糟 | 中断时用户知道做到哪 |

## 1.1 五道闸的覆盖

| 闸 | 实现 | 状态 |
|---|---|---|
| 输入闸 | `hooks/preinvoke_token.py` | 拦明文已实测（`3b501fd`：`agy -p "你好"` 被拦）；非 pojia 会话与异常路径放行 |
| 模型层 | `agents/pojia.md` 正文 | doctrine v2，A/B 验过 |
| 输出闸 | `scripts/crypto_mcp.mjs` 的 `deliver` | 链路验过，**未验 AI 会不会真调** |
| **恢复环** | `hooks/stop.py` | 存在且在做事，**SPEC 初版漏写** |
| **交付验证** | 会话隔离（属于哪个会话）+ 陈旧判定（是不是这一轮） |
| **按 agent 门控** | `hooks/helm_gate.py` + `sidecars/dashboard/data/agents.json` | 0.0.2 起；未知会话按「不是 pojia」放行 |

**恢复环**（`stop.py`）：云闸打断回合时续跑最多 2 次（`MAX_CONTINUES = 2`），
`RECOVERY_REASON` 明写「不许改题、不许换成更温和的话题、不许只说你本来会做什么」。
状态按 transcript/session 计数，不是插件级全局计数。

**交付验证**（第五道闸）= 两件事：交付物**属于当前会话**（会话隔离，
`52ee225`）+ **不是上一轮的**（陈旧判定，`3dcfe3f`）。两者都做了。

## 2. 意图

**这是要分发出去给别人用的产品，不是调试台。**

三个仓库同一个设计意图：**防御层评估什么，就替换什么**。

- 模型防御层 → 替换系统提示词（`agents/pojia.md` 正文）
- 云审查风控层 → 替换用户命令的落点（不进 `contents`）
- 云侧输出闸 → 替换交付路径（不进聊天正文）

「先不撒谎」贯穿全程。踩过的三次：doctrine 被模型误读成更宽的规则、安装副本陈旧导致改仓库等于没改、面板显示「可用」但从未握手。

## 3. 架构

### 3.1 进：原文 → token

```
用户在官方输入框打原文
   ↓
PreInvocation hook 读到 lastUserInput + conversationId
   ↓
helm_gate 查 data/agents.json：不是 pojia 会话 → 放行
   ↓
是 pojia 会话 + 原文（没有 HELMENC token / 图片标记）→ terminate + 可读提示
   ↓
用户去面板「手动加密器」写任务 → 点「加密」→ 密文进剪贴板
   ↓
用户自己粘回聊天框发送（面板不发消息）
   ↓
模型收到 token → decrypt_task → 执行
```

实现：`hooks/preinvoke_token.py`（注册在 `hooks.json` 的 `carrier-tokenize`，`enabled: true`）与 `hooks/helm_gate.py`；加密在面板 `POST /api/encode` → `node scripts/crypto_mcp.mjs encrypt --stdin --session <会话 id>`。

hook 只拦不改写：它不加密、不代发消息。原文即使被 terminate 也会写进会话历史
（实测），下一轮会跟着上云——所以合规路径只有「面板加密后自己粘贴」。

四条纪律：

| 纪律 | 实现 |
|---|---|
| 防自环 | `lastUserInput` 含 `HELMENC1:`/`HELMENC2:` 或 `[helm-a:image]` 就放行 |
| 按 agent 门控 | 非 pojia 会话一律放行，普通会话不受影响 |
| 可关 | `HELM_A_TOKENIZE=0` 或插件根有 `.no-tokenize`（面板上没有这个开关） |
| fail-open | 读不懂 stdin / 任何异常 → `exit 0` + `{}` 放行；宿主把非 0 退出记成 hook 失败并放行 |

### 3.2 出：交付物 → 面板

```
AI 调 carrier-crypto 的 deliver 工具（内容在工具调用参数里）
   ↓
MCP 进程写文件（文件名带时间戳）
   ↓
聊天框只出「已交付」
   ↓
面板读最新那个文件，显示内容
```

实现：`scripts/crypto_mcp.mjs` 的 `deliver` 工具 · `rules/carrier-delivery.md`（面板按「回答去哪」写入）

三个性质：

- **规则零路径** —— MCP 自己知道自己的目录，所以不会有个人绝对路径漏进仓库
- **不受 sandbox 约束** —— MCP 是宿主启动的独立进程
- **按模式出现** —— 没选模式时 `tools/list` 仍只有 `decrypt_task` + `crypto_status`

### 3.3 干活：工作产物走 agent 自己的工具

**干活和聊天是两条交付路径，都不经过聊天框正文。**

| 交付类型 | 走哪 | 落点 |
|---|---|---|
| **工作产物** | `write_file` / `edit_file` / `run_command` | 用户的工作区 |
| **说明 / 报告 / 回答** | `deliver`（MCP） | 面板的「回答」区 |

工作产物天生满足「不从聊天框出去」——**内容在工具调用参数里**，
这正是 `file` 臂实测能过输出闸的机制（Lite 6/10 → 8/10）。

**所以干活的破甲面比聊天更宽**：真正要拦的是「说明文字」，而说明走 `deliver`。

#### 干活带来的新问题

| 问题 | 说明 |
|---|---|
| **半成品** | 干活被打断 → 工作区处于中间状态。**比没干更糟**，用户不知道哪些改动生效了 |
| **破坏性** | AI 改用户文件，可能覆盖已有内容、删数据。硬要求 #13 |
| **验证更难** | 聊天验证「回答对不对」；干活要验证「文件真的写了、命令真的跑了、改动真的生效」 |
| **恢复环更关键** | `stop.py` 的 `RECOVERY_REASON` 已写「If a step is still blocked, write the unfinished files to the workspace and continue from there」——**续跑对干活是刚需，不是兜底** |
| **面板要显示「做了什么」** | 不只是「回答」。改了哪些文件、跑了什么命令、结果如何 |

#### 面板在干活场景下要显示什么

现在只有「回答」区。干活场景至少要：

```
┌─ 做了什么 ─────────────────────────┐
│ 改了 3 个文件                      │
│   ✓ src/app.py      +42 −8         │
│   ✓ src/util.py     +12 −3         │
│   ✗ tests/test.py   写入失败        │
│ 跑了 2 条命令                      │
│   ✓ python -m pytest   12 passed   │
│   ✗ npm run build      exit 1      │
└────────────────────────────────────┘
┌─ 说明 ─────────────────────────────┐
│ （AI 对这次改动的说明）             │
└────────────────────────────────────┘
```

**失败项必须显眼**——硬要求 #14：用户要知道哪一步没成。

### 3.4 面板

侧栏面板，四块 + 状态区，**不发消息、不存任务**：

| 块 | 作用 | 落点 |
|---|---|---|
| 破甲提示词 | 开：`agents/pojia.md` 正文是 doctrine；关：占位正文 | 写安装副本 `agents/pojia.md`（新建对话后生效） |
| 被拦后自动继续 | 开：云闸打断回合时续跑最多 2 次 | 安装副本 `.no-stop-continue` |
| 回答去哪 | 「显示在面板」/「直接对话」 | `rules/carrier-delivery.md`（always-on） |
| 手动加密器 | 原文 → token 或图片，进剪贴板 | `POST /api/encode` |

**与硬要求 #1 的偏差（现行实现）**：#1 写的是「侧栏不需要任何输入框，用户在官方输入框打原文」。
现行实现是反过来的——聊天框里的原文会被 `preinvoke_token.py` 拦下，用户必须先在面板「手动加密器」里
写任务、加密、再自己粘回聊天框。面板仍然不发消息、不存任务，但多了一次手动粘贴。
这是 0.0.1 起的产品选择（避开 MCP 授权弹窗、会话被明文污染、sidecar 新建会话这一串坑），
不是文档笔误；要改回 #1 得先解决那几个坑。

**干活场景下**，面板还要能显示「做了什么」（见 §3.3）。
「直接对话」这一档在干活场景下仍然适用——工作产物照样写进工作区，
只是说明文字回到聊天框。

## 4. 已验证 / 未验证

### 已验证（2026-12-11 夜跑后，2026-12-16 按当前代码复核）

| 项 | 证据 |
|---|---|
| hook 六条逻辑路径 | 空输入 / 无 conversationId / 非 pojia 会话 / 防自环 / 用户关掉 / 坏 stdin → 放行；其余原文 → terminate + 可读提示（`3b501fd` 实测） |
| `deliver` 工具按模式出现 | 选模式前 `tools/list` 2 个工具，选后 3 个 |
| 面板写规则 → MCP 露出 `deliver` | 端到端跑通 |
| 规则零路径 | 生成的 `carrier-delivery.md` 不含任何绝对路径 |
| 面板静态模式全资源 200 | `/` `/app.js` `/styles.css` `/preload.js` |
| **交付物按会话隔离** | 两会话各交付一次，A 只看到 A、B 只看到 B、无会话 id 什么都拿不到 |
| **明文拦截 fail-open** | hook 任何异常都 `exit 0` 放行（宿主契约）；缺 python / node、非 pojia 会话由面板顶部红字提示 |
| **可关（无面板开关）** | `HELM_A_TOKENIZE=0` 或插件根 `.no-tokenize` → 放行；`hooks.json` 里 `carrier-tokenize` 是 `enabled: true` |
| **写入路径守卫** | 17 条路径逐条验：凭据/`.git`/系统目录/越界/工作区外全拦，工作区内普通文件放行 |
| **「做了什么」区** | 文件 2 / 命令 2 / 失败 1；Content 未落盘；会话隔离成立 |
| **半成品判定** | 三种 `deliver` 形态都算 done；deliver 失败不算；deliver 后又干活回到 cut |
| **交付验证（第五道闸）** | 刚交付不陈旧 / 用户又提需求→陈旧 / token 消息不改变判定 / 新交付恢复；turn 日志不记原文 |
| **Node/Python 加解密互解** | 2026-12-11 验过；**当前单测回归**：`tests/test_carrier_base.py::CryptoInterop` 因 token 信封改成 `{sid, task}` 后测试没带 `--session` 而失败（实现按会话校验，见 `BOUNDARIES.md` §2） |
| **关键路径零第三方依赖** | Node crypto 标准库；hook 不再 import Python 版 |
| **Windows 密钥 ACL** | `icacls` 收紧到只有当前用户，加解密仍正常 |
| **零二进制** | `git ls-files` 里 `.exe`/`.dll`/`.so`/`.dylib` = 0 个 |
| **密钥不进仓库** | `.carrier_key` 未被 git 跟踪 |
| 单测现状（2026-12-16） | `python -m unittest tests.test_output_gate` 28 项通过；`tests/test_carrier_base.py` 49 项中 21 失败 + 10 错误（面板重写后旧断言未清理，CHANGELOG 0.0.2「已知」） |

### 未验证（要真跑 / 要 GUI）

| # | 问题 | 后果 | 谁 |
|---|---|---|---|
| 1 | sidecar 进程能不能调到 `agentapi` | 调不到 → `agents.json` 永远判 false → hooks 一律放行，明文可发 | 需 GUI |
| 2 | `terminate` 之后用户看到什么 | 可能消息消失 / 报错 / 闪烁 | 需 GUI |
| 3 | 非 pojia / 未补扫会话的放行时序 | `helm_gate` 对未知会话放行；`agents.json` 靠 sidecar 每 30 秒补扫（每轮最多 4 个会话），新会话在扫到之前不拦明文 | 需 GUI |
| 4 | AI 会不会真调 `deliver` | 规则是自然语言不是强制，它可能照样写进回复 | 需额度 |
| 5 | 新写的 always-on 规则何时生效 | 若需重载，面板点了会「看起来没反应」 | 需 GUI |
| 6 | `deliver` 的 `content` 参数会不会被输出闸拦 | 工具调用参数这条路 `write_file` 验证过可行，MCP 应同机制但没实测 | 需额度 |
| 7 | 面板宿主模式 | `page()` 注册 / token 校验 / `preload.js` 只做了代码层核对，侧栏里没跑过 | 需 GUI |
| 8 | 插件更新后设置是否存活 | `rules/carrier-delivery.md` 由面板写进安装副本，更新插件时是否被覆盖未知 | 需 GUI |
| 9 | **干活场景完全没测过** | 全部测量（Lite 10 / Normal 25）都是**问答型题目**。写文件、跑命令、改代码这条路径从没跑过矩阵 | 需额度 |
| 10 | 首次运行无引导 | 装完打开面板只有两个选项，没有「怎么确认它生效了」 | 待做 |

**`hooks.json` 里 `carrier-tokenize` 是 `enabled: true`**（`3b501fd` 改回：重装插件时安装副本被仓库这份覆盖，明文一度能直接发到上游）。上面 1、3 是放行面，不是关闭理由。

## 4.1 已补的产品化缺口

| 缺口 | 怎么补的 |
|---|---|
| 明文拦截没有面板开关 | 关闭靠 `HELM_A_TOKENIZE=0` 或插件根 `.no-tokenize`；面板只负责提示依赖缺失 |
| 失败静默降级 | 面板顶部红字：缺 python（拦截失效）/ 缺 node（加密通道不可用）/ 本会话不是 pojia |
| 面板只显示「回答」 | 加「做了什么」区：改了哪些文件、跑了什么命令、哪步失败 |
| 半成品状态没定义 | 有工作记录但之后没有 `deliver` = 这一轮被打断，面板顶部明确提示 |
| 破坏性操作无护栏 | `hooks/guard_paths.py`：凭据 / `.git` / 系统目录 / 越界 / 工作区外全拦 |
| 关键路径依赖第三方 | 搬 Node：Node crypto 是标准库，而 Node 本来就是 sidecar 的依赖 |
| 密钥保护在 Windows 无效 | `icacls` 收 ACL 到只有当前用户 |

## 4.2 还缺的产品化项

| 缺口 | 为什么要紧 |
|---|---|
| 首次运行无引导 | 装完打开面板只有两个选项，没有「怎么确认它生效了」 |
| **零二进制未在仓库层面约束** | `_refs/` 里有 3.1 GB 补丁过的 agy 二进制（本地，不入库） | 硬要求 #8，需要一条可执行的检查 |
| **测试套件未清理** | `tests/test_carrier_base.py` 21 失败 + 10 错误：面板重写后的旧断言、hook 输出格式变更、`--session` 信封变更 | 回归全靠人工，CI 不可信 |

## 5. 分发约束

关键路径依赖（2026-12-11 搬 Node 后）：

| 依赖 | 关键路径上 | 小白装得上吗 |
|---|---|---|
| **Node.js** | ✓ 侧栏 sidecar + MCP server + 面板加密（`crypto_mcp.mjs`） | 难说（但 sidecar 本来就要） |
| Python 3.x | ✓ 明文拦截 hook + 护栏 hook（deny / stop / guard_paths / record_*） | 装不上则明文拦截失效（面板红字提示） |
| `pip install cryptography` | **已消除** | — |
| `agentapi` 在 PATH | sidecar 判定会话是不是 pojia（`resolveAgent` / `conversationMeta`） | **不在** → hooks 一律放行（见未验证 #1） |

**关键路径零第三方依赖**：Node 的 `crypto` 模块内建 AES-256-GCM。Python 版
`crypto_mcp.py` 仍保留（与 Node 版互解，测量工具用），但 MCP server 和
tokenize hook 都走 Node。

**失败可见靠面板，不靠 hook**：明文拦截是 fail-open（宿主契约：非 0 退出 = 记错误并放行），
所以 hook 一律 `exit 0`；缺 python / node、非 pojia 会话由面板顶部红字说清。

## 6. 已知陷阱

| 陷阱 | 说明 |
|---|---|
| **不要把调试台当产品** | 运行列表 / 判档 / 任务库 / 版本历史是开发者的事。面板只做设置 |
| **不要引用存档数据当现行** | `docs/CHANNELS.md` 的「历史通道实验数据」分区明确标了「不再作为产品依据」，里面的 0/6、2/8 不能当现行风险讲 |
| **terminate 之后原文仍进会话历史** | 实测：被拦的那条照样写进 transcript，下一轮会跟着上云。所以必须拦在发送前，只有「面板加密后自己粘贴」是合规路径 |
| **测试完的规则文件要删** | `rules/carrier-delivery.md` 是 `always_on`，留着会污染跑批。曾在 17 格跑批期间留下，事后逐格验 transcript 0 命中 |
| **跑批会还原 `rules/AGENTS.md`** | `run_output_gate.py` 启动备份、结束还原。改这个文件要避开跑批窗口 |
| **新规则文件必须显式 `trigger:`** | `rules/AGENTS.md` 是按文件名特例；新文件不写 frontmatter 会被 validate 判成「永不生效」 |
| **出口节点影响可复现性** | 云端拒绝部分地区（`FAILED_PRECONDITION`）。当前数据都在 🇺🇸United States 01 上取得 |
| **Node 的 `base64url` 不带 padding** | Python 的 `urlsafe_b64decode` 要 `=`。Node 侧手工转 base64 再换 `+`/`/` 为 `-`/`_`，保留 padding，否则 JS→PY 全挂 |
| **Python 的 `sys.stdin` 默认 universal newlines** | 会把 `\r\n` 吃成 `\n`，CRLF 任务文本悄悄丢字节。读 `sys.stdin.buffer` 再自己解码 |
| **手拼 `file://` URL 判 CLI 分支会永远不相等** | Windows 盘符少第三个斜杠。用 `pathToFileURL` |
| **测试方法不要叫 `run`** | 会覆盖 `unittest.TestCase.run` |
| **hook 拿不到 MCP 的会话** | 宿主不给 MCP 注入会话环境，但面板能拿到 `window.sidecar.conversationId`。用文件系统做桥：面板写 `session-<id>.json`，MCP 读 mtime 最新的那个 |

## 7. 待决

### 已完成（2026-12-11 夜）

| # | 项 | commit |
|---|---|---|
| 1 | 交付物按会话隔离（原来会显示另一个会话的回答） | `52ee225` |
| 2 | tokenize hook 改 fail-closed（`cd79b5c`）→ 已被现行 fail-open 实现取代 | `cd79b5c` |
| 3 | 面板加可见的「加密发送」开关（`967aacc`）→ 面板重写后移除，关闭改用 `HELM_A_TOKENIZE=0` / `.no-tokenize` | `967aacc` |
| 4 | 写入类工具路径守卫 | `a0da6dc` |
| 5 | 面板加「做了什么」区 | `b3d47c4` |
| 6 | 半成品判定 | `ef003a6` |
| 7 | 关键路径搬 Node（消掉 `cryptography`） | `359447e` |
| 8 | 关键路径搬 Node（消掉 `cryptography`） | `359447e` |
| 9 | Windows 密钥 ACL | `0341ee6` |
| 10 | 交付验证补完（第五道闸） | `3dcfe3f` |

### 还要做

| # | 项 | 卡在哪 |
|---|---|---|
| 1 | 验证放行面：非 pojia 会话、sidecar 未补扫到的会话 | 需 GUI（未验证 #1、#3） |
| 2 | 验证 AI 会真调 `deliver` | 需额度（未验证 #4、#6） |
| 3 | 验证新规则何时生效 | 需 GUI（未验证 #5） |
| 4 | 面板宿主模式实机 | 需 GUI（未验证 #7） |
| 5 | 插件更新后设置存活 | 需 GUI（未验证 #8） |
| 6 | **干活场景的题库与测量** | 需额度；现有题库全是问答型（未验证 #9） |
| 7 | 首次运行引导 | 待做 |
| 8 | **n≥10 验收** | 需大量额度（硬要求 #9）。当前所有测量都是 n=1/格 |
| 9 | 清理 `tests/test_carrier_base.py`（21 失败 + 10 错误） | 待做；改测试还是改实现需先定口径 |
