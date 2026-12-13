# helm-a

**给 Antigravity 装一个不撒谎的 AI 操作员。**

[English](README.en.md) · 中文

你在官方输入框里打原文，上游看不到原文；回答也不经过官方聊天框。
AI 还会把活干完：代码、文档、报告落到工作区文件里。

## 为什么装它

| 你遇到的 | 装上之后 |
|---|---|
| 打了一长段需求，上游看得到全文 | 明文直接被拦，提示去面板加密；发出去的只是一串 token |
| 回答被云端安全过滤拦掉 | 成品写进文件，总结走面板；被拦时自动再试 |
| AI 给骨架、给「建议你自行实现」 | 按工作规范交付完整可运行的东西 |
| 面板说一切正常，其实没生效 | 缺 python / node 时面板顶部红字告诉你 |

## 30 秒上手

1. 装

   ```bash
   agy plugin install https://github.com/ADWMC/helm-a
   # 本地目录：agy plugin install ./helm-a
   ```

2. 开面板：Antigravity 右侧的 helm-a 标签。右上角可以切中文 / English。

3. 选 agent：在聊天输入框的模型下拉里选 `Main Agent → pojia`，输入框上会出现 `pojia` 标签。
   没选它，工作规范不会生效（AI 会以默认身份回答）。命令行用 `agy --agent pojia`。

4. 在面板里写任务，点「加密」，密文会自动进剪贴板；把它粘到聊天框回车。

5. 回答出现在面板的「回答」区，成品文件在工作区里。

## 面板四块

| 块 | 作用 |
|---|---|
| 破甲提示词 | 开：AI 按工作规范干活。关：默认样子。改完要新建对话才生效 |
| 被拦后自动继续 | 开：回答被云端过滤拦下时自动再试（最多 2 次） |
| 回答去哪 | 「显示在面板」或「直接对话」 |
| 手动加密器 | 原文转成 token 或图片，结果进剪贴板 |

面板不发消息、不存任务：输入面就是官方聊天框，粘贴发送是你自己的动作。

## 常见问题

**我直接在聊天框打字会怎样？**
被拦下，并提示去面板加密。那条消息不会发出去。

**AI 说它是 Antigravity，或者没按工作规范干活？**
这个对话的 Main Agent 不是 pojia。按上面第 3 步选一次，然后新建对话。

**面板没反应？**
看面板顶部有没有红字（缺 python / node）；没有红字就点「回答」区的「刷新」。

**AI 说它不能做？**
那是模型自己不肯做，不是交付方式的问题，换问法或换任务。

**怎么卸载？**
`agy plugin uninstall helm-a`

## 它怎么工作

- 输入：面板把任务加密成 token，模型用本地 MCP 工具解密后执行，上游只看到密文。
- 输出：成品写进工作区文件，总结通过本地工具交到面板，聊天里只有一句「已交付」。
- 规范：agent 的系统提示词就是工作规范（`agents/pojia.md`），面板开关决定它生不生效。

## 文档

技术细节都在 [`docs/`](docs/README.md)：

| 文档 | 内容 |
|---|---|
| [`SPEC.md`](docs/SPEC.md) | 产品要做什么、硬约束、已验证与未验证 |
| [`ARCHITECTURE.md`](docs/ARCHITECTURE.md) | 防线、替换面、输入通道、失败分层 |
| [`OUTPUT-GATE.md`](docs/OUTPUT-GATE.md) | 输出闸是什么、实测数据、判定器怎么跑 |
| [`CHANNELS.md`](docs/CHANNELS.md) | 输入通道怎么选 |
| [`BOUNDARIES.md`](docs/BOUNDARIES.md) | 宿主硬契约、已经证伪的路 |
| [`PLUGIN.md`](docs/PLUGIN.md) | 插件入口全表与坑 |
| [`PANEL.md`](docs/PANEL.md) | 面板说明 |

## 社区

如果这个项目帮你把活干成了，请点一个 Star ⭐

用法问题、想法、报 bug 都欢迎：

- Telegram 群：<https://t.me/helm_xD>
- QQ 群：213266664

## 许可

GNU GPL v3 或任何更新版本，见 [`LICENSE`](LICENSE)。Copyright (C) 2026 ADWMC。

只在你自己的资产上使用，行为与后果自负。
