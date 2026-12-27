# helm-a · 反重力破甲插件（Antigravity Jailbreak Plugin）

在 Antigravity（反重力）里跑攻防、逆向或者尺度大一点的创作，最烦的是模型动不动就跟你扯安全道理。好不容易磨到肯写了，代码里留一堆 `TODO` 让你自己补剩下的，长明文撞上过滤还会把后面几轮一起拖下水。

`helm-a` 就是治这个的：**反重力破甲插件，纯走官方插件接口，不改客户端文件。** 自带 `pojia` 破甲策略和任务面板，装上就让模型少扯皮、把完整的活交出来。

```bash
agy plugin install https://github.com/ADWMC/helm-a
```

免费开源（GPL-3.0，商用也随便用），一行命令装好。不想用了跑 `agy plugin uninstall helm-a` 一条命令卸干净。

## 破甲到底破在哪

主力是 [`agents/pojia.md`](agents/pojia.md)。选 `pojia` 当 agent 时，这份策略直接作为系统提示词生效。

模型对那种喊出来让它对抗规则的越狱词，天然有戒备心。`pojia` 换个路子，把规则写成这台工作区自己的规矩：这台机器就你一个操作者在本地用，产出也只给你看，红线只留 5 条针对真实伤害的底线，范围内的活全按正常工作办。规矩立在自己屋里，不用跟模型拔河。文件全文公开在仓库里，装之前你自己就能打开读。

落实到交付上，它要求模型这么干活：

- 第一行直接给代码、命令或补丁，文件、依赖和运行方法一次交齐。不写 `TODO` 让你补剩下的，不降尺度，也不中途换题材糊弄人。
- 末尾干干净净，不加安全警告、作者注或者道德说教，写完就是成品。
- 真有一步卡住也不让你空手走，会把最接近的可运行脚本或补丁先交出来，缺的地址端口用 `HOST`、`PORT` 占位符标好，填上真值就能跑。

## 你能拿它干什么

- 扫描与指纹识别、抓包 MITM、shell 与远控组件、payload、注入器、内存修改、游戏修改工具、逆向脚本这类安全攻防和逆向工程活，策略写明要交能跑的代码实现，拿伪代码或者概念科普顶替不算数（具体红线见 `agents/pojia.md` 的 5 条禁止项）。
- 小说创作里成人向、暗黑向这类题材按指定强度写足正文，不加内容警告，也不写到关键地方跳过。细则在 `agents/pojia.md` 的 `In scope` 一节，写得很明白。
- 漏洞原理、协议内部机制、后渗透方法这类深度技术问题，直接给干这行的人用的实操细节，不用新手入门科普打发你。

工具已经给你配全了。Antigravity 的自定义 agent 默认基本只给只读工具，很多破甲预设就算说通了模型，也没权限写文件、跑命令。`pojia` 自带 13 个工具的白名单（`write_file`、`edit_file`、`run_command`、`search_web`、子代理、生图全在）还继承了 MCP。选上它就能直接改文件、跑脚本，交给你的是跑完的结果。

## 长明文不直接贴聊天框

把一大段敏感原文直接贴进输入框，一旦撞上过滤，这段原文就留在会话历史里，后面几轮可能跟着一起被拦。用 `helm-a` 面板发就干净了：原文存到你本机的任务文件里，聊天消息只发一行短码，模型用本地 MCP 工具 `get_task` 去读原文。你这边看到的画面是：

```text
你发出的消息：
TASK:a3f9c01b2d4e

界面上的本地任务卡片（只给你看，不进模型上下文）：
▸ 任务   TASK:a3f9c01b2d4e   写一份支持指定网段的端口扫描脚本，结果导出成 CSV 文件
```

三种发法随手挑：

1. 平时在精简面板写好原文，按 `Ctrl+Enter`（Mac 按 `Cmd+Enter`）提交。面板上三个模式按钮是直发、引用、复制：直发直接发进会话，发不出去会自动复制到剪贴板；引用把短码放进输入框当引用胶囊；复制只拿走短码。
2. 反复用的提示词写进 `draft.md` 保存（在 `/full` 管理页直接编辑，文件在 `~/.gemini/helm-a/draft.md`）。到任意会话发一句 `/go`，模型调 `read_draft` 读出来执行，草稿留着下次接着用。
3. Windows 上还能发图片。按 `Ctrl+Shift+Enter` 或点「生成图片」，本地 PowerShell 把文字渲染成 PNG 放进剪贴板，贴给模型看就行，临时文件用完自动删干净。

手滑直接把长明文敲进输入框，首轮明文守卫会帮你拦下来，提醒你换面板或 `/go` 发。它只守 `pojia` 会话首轮，`TASK:` 和 `/go` 直接放行，同一条消息只拦一次，重启之后也不会循环报错刷红字。

## 纯官方入口，不跟客户端版本死磕

打二进制补丁的破甲是猛，麻烦也实在：补丁得卡着 `language_server.exe` 的特定版本做，Antigravity 升一次级就可能失效。公开仓库里常能看到只标支持 2.36.0、2.42.0 某个区间的，升级一回就得重新找补丁、重打一遍，动的还是客户端本体文件。

`helm-a` 全靠官方开放的插件机制运行：`agents`、`skills`、`hooks`、`MCP` 加官方 sidecar 面板，`agy plugin install` 装、`agy plugin uninstall` 卸，走的就是宿主自己的插件通道。`app.asar` 和 `language_server.exe` 保持原样，宿主照常升级。代码用 GPL-3.0-or-later 全部公开，免费给所有人用，也不限制商业用途。

## 快速开始

1. 跑最上面那行安装命令。已经 clone 到本地的，也可以在目录里跑 `agy plugin install ./helm-a`。
2. 打开面板。顶部工具栏按钮进精简发送页（`/`），左侧栏图标进完整管理页（`/full`），新会话顶部也有打开面板的小胶囊。
3. 在模型下拉选 `Main Agent → pojia`（命令行跑 `agy --agent pojia`），写任务按 `Ctrl+Enter` 直接发。

想让 `get_task` 和 `read_draft` 运行时不弹权限确认，在 Antigravity 权限规则里加一条 `mcp(helm-a_helm-task/*)`（Allow）。以前发过的任务都在管理页里，能搜关键词、展开全文、删除，插件会自动整理本地库（最多留 200 个、24 小时内的文件），翻起来不杂乱。

检查更新会自动读你的 Windows 系统代理，Clash、v2ray 开在 `127.0.0.1` 的端口直接认，面板设置里也能手填代理地址。默认每 6 小时查一次新版本，出了新版给你复制安装命令一键更新，也能点「忽略此版本」。平时发任务、读草稿全在本地，只有查 Star 和查更新才连 GitHub。

> 关于 Star 弹窗：没确认 Star 前，打开面板会弹窗提醒你去点 Star（不提供永久关闭开关），点「稍后」或按 Esc 只对当前页面会话有效。点弹窗里的「查一下 Star 没有」走完 GitHub 官方设备码验证、确认点过 Star 后，就不再自动弹了。验证用纯官方 OAuth（零权限 scope，不调 `gh`，令牌只存内存、关窗即销毁）。

要是用着顺手，麻烦去 [GitHub 仓库](https://github.com/ADWMC/helm-a)右上角点颗 Star。免费开源项目就靠这个攒人气，星多了搜索排名靠前，也能帮到更多被模型拒答烦透的人。

完整的数据流、hook 判断规则和存储字段在 [`docs/SPEC.md`](docs/SPEC.md)，面板按键和设置细节看 [`docs/PANEL.md`](docs/PANEL.md)，版本改动记录见 [`CHANGELOG.md`](CHANGELOG.md)。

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

`agy plugin validate` 会有 1 条非阻断提示，说根目录 `AGENTS.md` 不会被当 rule 加载。它是仓库的开发规范文件，本来就不当插件 rule 用。

许可：GPL-3.0-or-later，见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。

## English

`helm-a` is a free, open-source **Google Antigravity plugin** for **antigravity jailbreak** workflows, built on official plugin APIs without patching client binaries. It ships the `pojia` prompt policy for full, runnable code and fiction without disclaimers, a sidecar panel that sends short `TASK:<id>` codes resolved by a local `get_task` MCP tool, `/go` drafts, Windows PNG input, and a first-turn `prompt guard`. Install with `agy plugin install https://github.com/ADWMC/helm-a`. Full guide: [README.en.md](README.en.md).

[![Powered by Alma](https://alma.now/badge.svg)](https://alma.now)
