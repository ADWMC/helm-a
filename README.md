<div align="center">

# helm-a · 反重力破甲插件（Antigravity 官方插件工作台）

**给 Antigravity（反重力）用的纯官方入口破甲插件：任务存本地，聊天只发短码，模型用本地 MCP 取原文。**

[![License: GPL-3.0](https://img.shields.io/badge/license-GPL--3.0-blue.svg)](LICENSE)
[![Version](https://img.shields.io/badge/version-0.1.0-informational.svg)](https://github.com/ADWMC/helm-a/releases/tag/v0.1.0)
[![Plugin API](https://img.shields.io/badge/plugin%20API-official%20only-brightgreen)](#主要组件与存储)

[English](README.en.md) · 中文

</div>

破甲长明文直接敲进聊天框，一旦撞上安全过滤，那段文字已经留在会话历史里，后面每一轮都会带着它一起发去云端，整个会话可能连着被拦。`helm-a` 把这一步拆开：面板把原文存进你的电脑本地，聊天消息里只放一个 `TASK:<id>` 短码，模型拿到短码后调用本地 `get_task` 工具去读原文。

和给客户端打补丁的破甲工具比，它的核心优势是**纯官方插件入口**：只靠 Antigravity 官方开放的插件声明与接口（`agents`、`skills`、`hooks`、`MCP`、`sidecar`）运行。你的 `language_server.exe` 和 `app.asar` 保持原装，宿主升级照常走官方更新，不用追着版本号重做补丁。

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

装完在 Antigravity 里选 `pojia` agent，打开面板写任务、按 `Ctrl+Enter` 就能发。

> **English summary:** `helm-a` is an open-source **Google Antigravity plugin** for **antigravity jailbreak** prompt workflows and local task delivery, built strictly on **official Antigravity plugin APIs**. Its sidecar panel stores tasks locally and sends short `TASK:<id>` handles resolved by a local MCP server, alongside a first-turn prompt guard and `/go` drafts. It runs without patching client binaries or modifying `app.asar`. [Read the full English README](README.en.md).

## 纯官方入口，跟改客户端的做法差在哪

在 GitHub 上搜「反重力破甲」会出来好几类实现路线，按公开代码对比，上手前可以先看这几条：

| 对比项 | 补丁 / 接口改道类方案 | helm-a |
|---|---|---|
| 怎么装进 Antigravity | 修改 `language_server.exe`、打等长二进制补丁，或改模型请求接口地址（endpoint 改道） | 官方插件声明加载（`plugin.json`、`agents`、`skills`、`mcp_config.json`、`hooks.json`、`sidecar`），一条 `agy plugin install` 安装 |
| 客户端升级后 | 补丁通常绑死特定版本（公开仓库里常见标注支持 2.36.0、2.42.0），换版本要重新找偏移做补丁 | 走官方插件接口，客户端程序文件不动，跟官方插件机制加载 |
| 首轮明文怎么进会话 | 破甲预设直接写进用户消息、规则槽或提示词注入 | 原文存在本地 `~/.gemini/helm-a/tasks/<id>.txt`，用户消息里只有 `TASK:<id>`，模型用 MCP 工具 `get_task` 读取 |
| 明文拦截会不会误伤自己人 | 粗放拦截容易把正常输入一起拦，重启后 `invocationNum` 归零还可能循环 terminate 刷红字 | 只查 `pojia` 会话的首轮，`TASK:` 和 `/go` 精确放行，同一条用户消息按账本去重只拦一次，任何读取异常直接放行 |
| 授权协议 | 部分公开套件标注「非商业使用」或引流到论坛渠道 | GPL-3.0-or-later 自由开源，代码全在仓库里 |

还有一点日常体验上的差别：模型拿到的是短码，你自己在聊天界面里看到的是一个带原文前 180 字素预览的「任务卡片」。回看记录时不用猜这串 ID 对应哪段话。这张卡片只在本地界面显示，不进模型上下文。

## 上手：装上、选 pojia、开面板写任务

### 1. 安装与卸载

```bash
# 在线安装
agy plugin install https://github.com/ADWMC/helm-a

# 本地目录安装（先 git clone 到本地）
agy plugin install ./helm-a
```

### 2. 打开面板并选对 agent

- 左侧栏图标打开完整管理视图（`/full`），顶部工具栏按钮打开精简发送面板（`/`）。新会话顶部也会出现「打开 helm-a 面板」入口胶囊（可用环境变量 `HELM_A_NO_PILL=1` 关掉）。
- 在模型下拉里选择 `Main Agent → pojia`（CLI 用 `agy --agent pojia`）。这个选择很关键：插件的明文拦截和任务工具约定只在 `pojia` 会话下按预期工作，普通会话不会被 hook 拦。

### 3. 三种发任务的方式，按场景挑

1. **面板直发（默认）**：在面板写原文，按 `Ctrl+Enter`（Mac 用 `Cmd+Enter`）或点发送按钮。面板会先存成短 ID 再发送 `TASK:<id>`，屏幕上出现预览任务卡。输入框下方可切换 `send`（直接发，失败时退回复制到剪贴板）/ `pill`（放进输入框作引用胶囊）/ `copy`（只复制短码）。如果你只想把发过的原文再看一眼，管理页的任务列表支持筛选、展开全文和删除。
2. **`/go` 草稿（适合反复调的长提示词）**：在 `/full` 管理页编辑保存 `draft.md`（也可用本机任意编辑器改 `~/.gemini/helm-a/draft.md`），然后在任意会话发 `/go`，模型调用 `read_draft` 读出草稿执行，默认保留草稿不清空。
3. **转成图片发给模型（仅 Windows）**：按 `Ctrl+Shift+Enter` 或点「转成图片」，本地 PowerShell 把文字渲染成 PNG 写进剪贴板，粘贴发给模型读图。路径经环境变量传给 PowerShell，临时 `.txt` / `.png` 在 `finally` 里立即删除；剪贴板写入失败时页面会给出图片预览供右键复制。

两个安装后的实用提示：

- **少点一次权限确认**：想让 `get_task` / `read_draft` 直接执行不弹权限窗，在 Antigravity 的权限规则里加入 `mcp(helm-a_helm-task/*)`（Allow）。
- **Star 弹窗提前说清楚**：打开面板时它会弹窗请你去 GitHub 点颗 Star，**没有「不再自动弹」这个选项**。点「稍后」、Esc 或关掉窗口只对当前页面会话有效，下次重开面板还会来提醒；只有用面板里的「查一下 Star 没有」确认你点过 Star（`starred: true`）之后，它才不再自动弹。验证走 GitHub 官方 OAuth 设备流（零权限 scope，token 只在内存暂存、关窗即销毁，不调 `gh`），觉得烦可以先点「稍后」继续用，功能不受任何影响。

## 一个任务是怎么走完的

```text
面板写原文（或 node scripts/quick_clip.mjs 读剪贴板）
  → POST /api/task 存到 ~/.gemini/helm-a/tasks/<12位hex>.txt
  → 聊天消息里只发 TASK:<id>
      ├─ send 模式：调用宿主 window.sidecar.agent.sendMessage
      ├─ pill 模式：调用 window.sidecar.ui.addArtifactComment 放进输入框
      └─ copy 模式：只写入系统剪贴板
  → 模型调用本地 MCP 工具 get_task({ id }) 读回原文并执行
```

任务文件每次写入后自动清理：最多保留 200 个，修改超过 24 小时的会被删掉。`get_task` 严格按 ID 精确匹配文件，找不到就明确报 `task not found or expired`，不会随便拿最近一条别的任务塞给模型。想用剪贴板脚本免开面板也可以：Windows 下运行 `node scripts/quick_clip.mjs` 直接把剪贴板文本转成 `TASK:<id>`，加 `--image` 则直接生成图片。

## 它改变首轮输入方式，不承诺云端过滤失效

用之前把这几条边界看清楚，比事后失望强：

- 模型调用 `get_task` 读到原文后，这段文字会作为**工具结果**进入模型上下文，并随请求发往 Google 服务器。短码解决的是「长明文直接躺在用户输入消息字段里」，不提供传输加密，也不是让云端看不到内容。
- 云端内容安全过滤由 Google 服务端策略决定，回答阶段照样可能被拦。很多人搜 `antigravity filter bypass`（反重力过滤绕过）时找的是「被拦截后自动换词循环重试」那一类工具，helm-a 不做重试循环，它做的是前置的本地任务投递、草稿/图片通道和首轮明文守卫。
- 明文守卫采用 fail-open（出错放行）设计。刚创建的新会话还没缓存到 `pojia` 身份时，第一轮明文会直接放行，等 sidecar 后台查到身份写缓存后下一轮才按规则判定；hook 自身读取文件出错时也会放行。反过来，已经敲进输入框并由宿主写入会话历史的文本，hook 在模型调用前 terminate 也删不掉那条历史记录。
- `draft.md` 是全局共享的单文件，A 会话存的草稿在 B 会话发 `/go` 也会读到；删除本地任务文件也不会抹去已经写进会话轨迹的工具返回内容。
- 插件只在用户主动点 Star 验证或触发检查更新时访问 GitHub（检查更新默认缓存 6 小时，支持自定义 HTTP 代理和跟随系统代理），平时发任务、读草稿、调 hooks 全在本地完成。面板提供「忽略此版本」，不会自动下载或覆盖安装插件。

## 主要组件与存储

全部构建在 Antigravity 官方插件组件之上，不使用 CDP 注入，不修改 `app.asar`：

| 组件 | 路径 | 作用 |
|---|---|---|
| Agent | `agents/pojia.md` | `pojia` 工作区策略与显式 `tools:` 工具白名单（`mainAgent: true`） |
| Skill | `skills/go/SKILL.md` | `/go` 触发 `read_draft` 读取 `draft.md`（`disable-model-invocation: true`，仅用户显式发 `/go` 时触发） |
| MCP | `mcp_config.json`（指向 `scripts/task_mcp.mjs`） | 唯一注册的 `helm-task` 服务，只暴露 `get_task` 和 `read_draft`（均 `eager: true`，不暴露列目录工具） |
| Hooks | `hooks.json`（`session_start.mjs`、`prompt_guard.mjs`） | `SessionStart` 注入仅 UI 可见的入口胶囊并入队会话；`PreInvocation` 做首轮明文拦截与去重（Node.js 原生实现，零第三方依赖，超时 10s） |
| Sidecar 面板 | `sidecars/dashboard/` | `/`（`AUX_PANE` 精简发送）与 `/full`（`SIDEBAR` 管理，含 50 条分页、关键词筛选、全文展开、草稿编辑），`theme.js` 跟随宿主浅/深主题 |
| Star 与更新 | `lib/star.mjs`、`lib/update.mjs`、`lib/net.mjs`（挂载于 `social.js`） | 纯 OAuth 设备流 Star 确认与代理感知的版本检查；提供「忽略此版本」 |
| 公共存储 | `scripts/lib/store.mjs` | 默认数据目录 `~/.gemini/helm-a`（可用 `HELM_A_DATA_DIR` 覆盖），MCP、hooks、面板和脚本共用 |

想深入了解某一块的实现细节和证据边界：

- [`docs/PANEL.md`](docs/PANEL.md)：面板两个视图的按钮、快捷键、分页和设置细节
- [`docs/SPEC.md`](docs/SPEC.md)：完整产品规格、hook 判定顺序、存储文件布局、环境变量开关与测试矩阵
- [`docs/README.md`](docs/README.md)：文档索引、历史证据与输出闸评测工具的边界说明
- [`CHANGELOG.md`](CHANGELOG.md)：从 0.0.3 到 0.1.0 的完整版本变更记录
- [`docs/archive/`](docs/archive/)：0.0.x 加密 token 时代的旧文档存档（仅作历史记录，不要照着操作当前版本）

## 测试与验证

```bash
# 核心插件测试（store / MCP / hooks / 图片渲染 / 静态服务安全，13 项）
node --test tests/test_helm_a.mjs

# 主题与模板结构单元测试（7 项）
node --test tests/test_dashboard_theme.mjs

# 真实官方 preload 跨 iframe 宿主主题浏览器回归（32 项，需本机 Edge/Chromium）
node --test tests/test_host_theme_browser.mjs

# Star / 检查更新后端与路由测试（8 项，纯本地 mock，不触网、不调用 gh CLI）
node --test tests/test_star_update.mjs

# Star 与更新弹窗真实浏览器测试（47 项检查，含真实 GitHub 一次性取码与中断测试，需本机 Edge/Chromium）
node --test tests/test_social_browser.mjs

# 历史输出闸判定器与编解码单测（28 项，评测脚本本身仅作存档）
python -m unittest tests.test_output_gate

# 官方插件结构校验
agy plugin validate --json .

# 卸载
agy plugin uninstall helm-a
```

`agy plugin validate` 会给出 1 条非阻断 warning（根目录 `AGENTS.md` 提示不会被当 rule 加载）。该文件是仓库开发规范，不属于插件 rule。

## 许可

GNU GPL v3 或任何更新版本（GPL-3.0-or-later），见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
