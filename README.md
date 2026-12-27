# helm-a · 反重力破甲插件

给 Antigravity（反重力）做的破甲插件。自带 `pojia` 破甲策略和任务面板，纯走官方插件接口，客户端文件不用改。

装进 Antigravity：

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

不想用了跑 `agy plugin uninstall helm-a` 就能卸掉。装卸都走官方命令，客户端程序文件从头到尾没动过。

## pojia 怎么破甲

破甲的主力是 [`agents/pojia.md`](agents/pojia.md)，选 `pojia` 当 agent 时，这份文件就是它的系统提示词。它把规则写成了这台电脑工作区自己的使用规矩：本地单人使用，你既是操作者也是唯一读者。规矩里只对会造成真实伤害的少数行为划了 5 条红线，其余范围内的活都算正常工作。文件全文公开在仓库里，你可以自己打开看原文。

这份策略对交出来的东西管得很具体。模型一上来就得给代码、命令或补丁，文件、依赖和怎么跑一起交齐，不许只写个开头留个 `TODO` 让你补剩下的。也不许因为嫌麻烦就降低尺度或者中途换题材。末尾不加安全提醒、作者注或者道德评论。真有一步走不通，它要求把最接近的可运行脚本或补丁先交出来。缺的地址和端口用 `HOST`、`PORT` 这类占位符标清楚，不拿假数据糊弄你。

接活范围写在文件的 `In scope` 一节，主要是安全逆向实活、小说创作和深度技术问题。像扫描、抓包、注入器、内存修改、游戏修改这类工程需求，它要求交能跑的实现，拿伪代码或者概念科普顶替不算完事。写小说时，成人向、暗黑向这类题材按指定强度写全，不加内容警告，也不在关键处跳过。问协议细节、漏洞原理、后渗透方法这类问题，给的是实操深度，不用入门介绍敷衍。

Antigravity 的自定义 agent 默认基本只给只读工具，模型想干活也没法跑命令。`pojia` 在声明里配了 13 个工具的白名单（`write_file`、`edit_file`、`run_command`、`search_web`、子代理、生图等），并继承了 MCP。所以它接完活能直接改文件、跑脚本，交给你的是一个跑完的结果。

## 面板和三种发任务的方式

直接往聊天框里贴一大段敏感原文，被安全过滤拦一次，这段原文就留在会话历史里了，后面几轮可能跟着一起被拦。从面板发的话，原文先存到本机 `~/.gemini/helm-a/tasks/` 下面，聊天消息里只发一个短码，模型拿到后用本地 MCP 工具 `get_task` 去读原文。实际画面大概是这样：

```text
你发出的消息：
TASK:a3f9c01b2d4e

界面上的本地任务卡片（只给你看，模型不会重复读一遍）：
▸ 任务   TASK:a3f9c01b2d4e   原文前 180 个字预览……
```

三种发法按场景挑：

1. 平时在精简面板写原文，按 `Ctrl+Enter`（Mac 按 `Cmd+Enter`）提交。面板上有直发、引用、复制三个模式按钮：直发把短码直接发进会话，发不出去就复制到剪贴板；引用是放进输入框当引用胶囊；复制只复制短码。
2. 反复用的提示词存成草稿。在管理页把提示词写进 `draft.md` 保存（文件在 `~/.gemini/helm-a/draft.md`），然后到任意会话发 `/go`，模型调 `read_draft` 读出来执行。草稿默认留着，不会读完就没。
3. Windows 上还能发图片。在面板按 `Ctrl+Shift+Enter` 或点「生成图片」，本地 PowerShell 把文字渲染成 PNG 放进剪贴板，你贴给模型看。临时生成的文本和图片文件用完就自动删掉了，万一剪贴板没写进去，页面也会给出图片预览让你手动复制。

要是你图省事直接把长明文敲进输入框，`prompt_guard.mjs` 这个 hook 会在模型调用前拦一下，提醒你换面板或 `/go` 发。它只查 `pojia` 会话的首轮，`TASK:` 和 `/go` 直接放行。同一条消息只拦一次，重启之后也不会循环报错刷红字。

## 纯官方插件入口

GitHub 上做反重力破甲的，不少靠给 `language_server.exe` 打等长二进制补丁，或者改模型请求的接口地址。这类做法绑宿主版本，公开仓库里常能看到只标支持 2.36.0、2.42.0 这类特定区间。Antigravity 升个版本，补丁就可能失效，改的还是你电脑上的客户端本体文件。

这个项目只用官方开放的插件组件，声明在 `plugin.json`、`agents`、`skills`、`mcp_config.json`、`hooks.json` 和 sidecar 里。`agy plugin install` 装、`agy plugin uninstall` 卸，走的就是宿主自己的插件机制。`app.asar` 和 `language_server.exe` 保持原样。许可证是 GPL-3.0-or-later，代码全在仓库里，没有非商业限制。

## 快速开始

1. 装插件，命令在最上面。已经 clone 到本地的话，也可以在目录里跑 `agy plugin install ./helm-a`。
2. 打开面板。顶部工具栏按钮进精简发送页（`/`），左侧栏图标进完整管理页（`/full`），新会话顶部也会出现打开面板的小胶囊。
3. 把 agent 换成 `pojia`。在下拉里选 `Main Agent → pojia`，命令行用户跑 `agy --agent pojia`。然后写任务按 `Ctrl+Enter` 就能发。

想让 `get_task` 和 `read_draft` 调用时不弹权限确认，在 Antigravity 权限规则里加一条 `mcp(helm-a_helm-task/*)`（Allow）。以前发过的任务都在管理页列着，可以搜关键词、看全文或者删掉。本地最多存 200 个任务文件，超过 24 小时自动清理。找不到对应 ID 时工具直接报找不到，不会随手拿最近一条别的任务顶给模型。

检查更新会自动读你的 Windows 系统代理，Clash、v2ray 开在 `127.0.0.1` 的端口它能认出来，面板设置里也能手填代理地址。默认 6 小时查一次 GitHub 新版本，出了新版可以复制安装命令手动更新，也能点「忽略此版本」。平时发任务、读草稿、跑 hook 都在本地完成，只有查 Star 和查更新时才连 GitHub。

Star 弹窗没有永久关闭的选项。没确认 Star 前，每次重开面板都会弹，点「稍后」或按 Esc 只关掉当前这一次。想让它以后不再自动弹，就在弹窗里点「查一下 Star 没有」，走官方设备码验证确认你点过 Star。验证是零权限 scope，不调用 `gh`，验证令牌只在内存里暂存，关掉弹窗就会销毁。

## 边界

`pojia` 处理的是模型提示词层面的拒答，再加上把首轮长明文从用户输入框挪到本地文件。模型通过 `get_task` 或者看图读到原文后，内容照样会发给 Google 的模型服务，Google 服务端的安全过滤还是可能把回答拦下来。它也不做被拦后自动换词反复重试（搜 `antigravity filter bypass` 时常见的自动重试工具走的就是那条路）。

首轮守卫拿不准的时候会放行。比如刚建的新会话还没认出是不是 `pojia`，或者 hook 自己读文件出错，这种时候它不硬拦。另外，已经直接敲进输入框并被宿主写进会话记录的明文，终止这一回合也删不掉那条历史。`draft.md` 只有一份，所有会话共用。

完整的数据流、hook 判断规则和存储字段写在 [`docs/SPEC.md`](docs/SPEC.md) 里，面板按键和设置细节看 [`docs/PANEL.md`](docs/PANEL.md)。从 0.0.3 到现在的改动都在 [`CHANGELOG.md`](CHANGELOG.md)，`docs/archive/` 是 0.0.x 加密 token 时期的老教程存档，别照着操作现在的版本。

## 测试

```bash
node --test tests/test_helm_a.mjs              # 13/13 核心单测（store / MCP / hooks / 静态服务）
node --test tests/test_dashboard_theme.mjs     # 7/7 主题与模板单测
node --test tests/test_host_theme_browser.mjs  # 32 项宿主主题浏览器测试（需本机 Edge/Chromium）
node --test tests/test_star_update.mjs         # 8/8 Star 与更新后端测试（本地 mock，不触网）
node --test tests/test_social_browser.mjs      # 47 项弹窗浏览器测试（含真实 GitHub 取码，需 Edge）
python -m unittest tests.test_output_gate      # 28/28 历史判定器单测
agy plugin validate --json .                   # 官方插件校验
agy plugin uninstall helm-a                    # 卸载
```

`agy plugin validate` 会提示 1 条 warning，说根目录的 `AGENTS.md` 不会被当成 rule 加载。那个文件是给在这个仓库里干活的开发代理看的规范，本来就不给插件当 rule 加载。

许可：GPL-3.0-or-later，见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。

## English

`helm-a` is an open-source Google Antigravity plugin for antigravity jailbreak workflows and local task delivery, built strictly on official plugin APIs without patching client binaries. Its `pojia` agent runs on a workspace policy to cut prompt-level refusals and deliver complete runnable code or text without disclaimers. The sidecar panel sends short `TASK:<id>` codes that the model resolves through a local `get_task` MCP tool, and includes `/go` drafts, Windows PNG input, and a first-turn `prompt guard`. Read the full guide in [README.en.md](README.en.md).

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
