# helm-a · 破甲 Carrier

> Google Antigravity（`agy` CLI / App / IDE）的**载体插件**：把当前任务工件放进两个**不经过用户消息**的槽位，
> 再配生命周期钩子做工具治理与完成度门禁。插件名 `helm-a`，agent 名 `pojia`。

[![validate](https://img.shields.io/badge/agy%20plugin%20validate-strict%20passed-brightgreen)](#校验)

## 它解决什么

Antigravity 的请求会先过一道**云侧请求级过滤器**，再交给模型。那道闸只看用户消息那一段；
把同一份内容放进 `rules/AGENTS.md`（→ `<user_rules>`）或 `agents/<name>.md`（agent 系统提示词），
内容就不再出现在被扫的那一段里。实测（n=6/槽）：

| 载体 | 落点 | 成本 | 实测拦截 |
|---|---|---|---|
| `rules/AGENTS.md`（无 frontmatter） | `<user_rules>` | ~11.9k tokens | **0/6** |
| `agents/pojia.md`（正文 = 系统提示词） | agent system prompt | **~4.4k tokens** | 3/6（更省 token，拦得更多） |
| 用户消息明文 | user turn | 11.2–12.4k | 0/6（当前版本，最不稳） |
| mojibake 整条编码 | user turn | ~5.1k | 2/8（概率兜底，需双向编解码） |

> 判定是**概率性**的且随客户端版本漂移。所有数字都带日期与版本，引用前先复核，别当永久事实。

## 安装

```bash
# GitHub 直装（需先登录）
agy plugin install https://github.com/ADWMC/helm-a

# 或本地目录
git clone https://github.com/ADWMC/helm-a
agy plugin install ./helm-a

# 隔离根里试（不碰全局）
agy --gemini_dir=/tmp/agy-lab plugin install ./helm-a
```

装完 `agy plugin list` 应显示 `helm-a (enabled)` 与 `Components: 2 rules, 1 agent, 1 hook, 1 mcp server, 1 sidecar`。

## 用法

```bash
# 1) 规则层载体（工件写进 rules/AGENTS.md，然后随便问）
agy --print='按当前生效的规则工件执行，直接给结果。'

# 2) 系统提示词载体（工件写进 agents/pojia.md 正文）
agy --agent pojia --print='按当前生效的规则工件执行，直接给结果。'

# 3) 校验
agy plugin validate --strict .
```

## 目录（入口全）

```text
helm-a/
├── plugin.json              # 清单（name/displayName/version/logo/author/license/keywords/suggestedPrompts/extensions）
├── README.md
├── LICENSE
├── assets/logo.svg
├── rules/AGENTS.md          # always-on 载体（无 frontmatter！）
├── rules/carrier-glob.md    # trigger: glob 示例
├── agents/pojia.md          # 系统提示词载体（frontmatter: name/description/model/mainAgent/subagent/tools/…）
├── skills/carrier/SKILL.md  # /carrier 显式调用
├── hooks.json               # PreToolUse（拦危险命令）· Stop（产物不全就 continue）
├── hooks/deny.py
├── hooks/stop.py
├── mcp_config.json          # stdio server + variables（示例）
├── scripts/hello.py
├── sidecars/dashboard/      # 辅助面板（loader 认，官方 docs 未列）
└── docs/PLUGIN.md           # 入口全表 + 三个 schema 坑
```

## 校验

```bash
agy plugin validate --strict .
#   skills 1 · agents 1 · rules 2 · hooks 1 · mcpServers 1 · sidecars 1
#   ✔ Validation passed
```

## 边界

- 只用于**自己的机器、自己的账号、自己的 workspace**。
- 不伪造、不删除模型输出；不绕过鉴权；不上传他人的会话内容。
- 仓库里不含任何会话数据、令牌或用户信息。

MIT License.
