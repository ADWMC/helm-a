> **历史存档（0.0.x 版本，最后更新 2026-12-16，仅保留作历史研究记录）**
> 本文描述的 `HELMENC1/2` 加密 token、`carrier-crypto` 的 `decrypt_task`/`deliver`、`rules/AGENTS.md`、`hooks/*.py` Python 钩子和 `stop.py` 恢复环等机制已在 0.1.0 退役，文中引用的部分代码文件在仓库中已不存在。**不代表当前 0.1.1 版本的实现或行为。**
> 当前架构与使用说明请阅读 [`../../README.md`](../../README.md)、[`../SPEC.md`](../SPEC.md)、[`../PANEL.md`](../PANEL.md)。

# 已知问题清单

审查对象：helm-a `0.0.3`（commit `8582e66`）+ Antigravity App `2.43.1`（Windows）+ 内置 `sidecar_sdk` `1.0.0`。
审查日期：2026-12-26。
范围：hooks、插件入口、面板/设置/交付、插件 SDK 与 UI 挂载、测试与文档卫生。

审查方法：源码定位 + 本机复现命令 + 官方文档 + OpenCodeReview CLI（`ocr scan`）。
注意：这里的 `ocr` 是 **OpenCodeReview 代码审查 CLI**（npm 全局安装的 `ocr`），不是 Optical Character Recognition。

状态只用四种：

- `待决策`：问题确认，尚未决定改不改或怎么改。
- `已修复未验证`：代码已改，未复跑验证。
- `已修复并验证`：代码已改，有可复现的验证结果。
- `已知问题`：确认存在，但按当前设计不修或暂不修。

严重度：高 / 中 / 低。`高` = 会直接导致功能错误、数据丢失或隐私残留；`中` = 特定场景下出错或明显削弱效果；`低` = 边界、卫生、可维护性问题。

## 总表

| ID | 问题 | 严重度 | 状态 |
|---|---|---|---|
| H-01 | `deliver` 永远记不到「完成」，面板状态恒为半成品 | 高 | 待决策 |
| H-02 | 明文拦截可被 `HELMENC1:` 子串绕过 | 高 | 待决策 |
| H-03 | `stop.py` 实际只能 continue 一次，计数跨回合不重置 | 中 | 待决策 |
| H-04 | `stop.py` 未检查 `fullyIdle` | 中 | 待决策 |
| H-05 | `deny.py` 只匹配命令行首词，包一层 shell 即绕过 | 中 | 待决策 |
| H-06 | agent 门控缓存容量不足，新会话长时间 fail-open | 中 | 待决策 |
| H-07 | `is_pojia` 不校验 `checkedAt`，旧判断永久有效 | 中 | 待决策 |
| H-08 | 原生 `PreInvocation` 拦截的提示仍留在会话历史 | 中 | 待决策 |
| H-09 | `guard_paths.py` 前缀误伤、roots 为空放行、不解析符号链接 | 低 | 待决策 |
| H-10 | hook 依赖 `python`，缺失时全部 fail-open | 低 | 已知问题 |
| E-01 | 运行时状态与密钥写在安装目录，更新即丢 | 高 | 待决策 |
| E-02 | 图片臂把任务原文留在安装目录，永不清理 | 高 | 待决策 |
| E-03 | 「破甲提示词」关闭变体丢了 `tools` 白名单 | 中 | 待决策 |
| E-04 | 三个已废弃/全局可见组件仍随插件分发 | 中 | 待决策 |
| E-05 | 交付规则在 sidecar 启动时才生成，sidecar 不跑则 `deliver` 消失 | 中 | 待决策 |
| E-06 | `plugin.json` 元数据过期 + 根 `AGENTS.md` 触发 validate 警告 | 低 | 待决策 |
| E-07 | `crypto_mcp.py` / `requirements.txt` 是死文件 | 低 | 待决策 |
| S-01 | `deliver` 用「最新 session 文件」猜会话，多面板会送错 | 中 | 待决策 |
| S-02 | `decrypt_task` 不校验 token 的 sid 等于当前会话 | 中 | 待决策 |
| S-03 | `state()` 读接口有写副作用 | 低 | 待决策 |
| S-04 | 依赖警告只在 sidecar 启动时计算一次 | 低 | 待决策 |
| S-05 | 独立模式（`serveStatic`）没有 token / Origin 校验，可被本地 CSRF | 中 | 待决策 |
| S-06 | 没有会话时加密器必然失败，整页视图无法生成 token | 中 | 待决策 |
| R-01 | `stop.py` 的 `_next_count` 无 try/except，状态目录不可写会非零退出 | 中 | 待决策 |
| R-02 | `record_work.py` / `guard_paths.py` 有未使用的 import | 低 | 待决策 |
| R-03 | `record_turn.py` / `record_work.py` 吞掉所有异常且无任何日志 | 低 | 待决策 |
| R-04 | `deny.py` 对畸形 `toolCall` 会 AttributeError → 非零退出 → fail-open | 中 | 待决策 |
| R-05 | `guard_paths.py` 的 `.env` 正则漏掉 `.env.production.local` 等多段后缀 | 中 | 待决策 |
| R-06 | styles.css 的 placeholder 对比度约 3.1:1，低于 WCAG AA 4.5:1 | 低 | 待决策 |
| R-07 | styles.css 缺少 `#enc-text` / `.switch input` 的 focus-visible 样式 | 中 | 待决策 |
| R-08 | styles.css 的 `prefers-color-scheme: dark` 只改 color-scheme，回退色值仍是浅色 | 中 | 待决策 |
| D-01 | 官方文档没有 `sidecar_sdk` 的 API 参考 | 文档缺口 | 已知问题 |
| D-02 | `ui_config` / `SIDECAR_UI_ENTRYPOINT_*` 只存在于宿主二进制 | 文档缺口 | 已知问题 |
| D-03 | `FULL_PANE` / `SIDEBAR` 未在本机实机验证 | 待验证 | 待决策 |
| T-01 | 测试套件是红的 | 中 | 待决策 |
| T-02 | `docs/README.md` 与 `BOUNDARIES.md` 的测试/缺陷数字过期 | 低 | 已修复并验证 |
| DF-01 | 发送路径只能「拦」不能「改写」：设计上用户必须去侧栏重写一遍再粘贴 | 高 | 待决策 |
| DF-02 | 被拦明文留在轨迹里毒化会话：后续连 token 轮也一起被云过滤打死 | 高 | 待决策 |
| DF-03 | 解密工具把明文写进 tool result：下一轮推理输入里明文照常上云 | 高 | 待决策 |
| DF-04 | 门控作用域错位：rules 对所有会话注入、deliver 对所有会话列出，门控判据是文本子串 | 高 | 待决策 |
| DF-05 | 恢复环重试被证无效：102 个触发 stop hook 的会话里 72% 回合续跑后仍失败 | 高 | 待决策 |
| DF-06 | 半成品状态用可选 deliver 时间戳判定，与真实中断无因果关系 | 中 | 待决策 |
| DF-07 | 同一面板同时承担「输入器 + 收件箱 + 工作日志台 + 设置 + 推广」，职责互相挤占 | 中 | 待决策 |
| DF-08 | 开关靠改全局 agent 文件、密钥放安装目录：跨会话串扰且随更新重置 | 高 | 待决策 |
| DF-09 | 数据护栏仅对缓存命中的 pojia 生效，且不拦截覆盖工作区已有文件 | 高 | 待决策 |
| DF-10 | MCP 用「最后加载面板」当当前会话：deliver 写入最近打开面板对应的会话 | 中 | 待决策 |

## 1. Hook 层

### H-01 `deliver` 永远记不到「完成」，面板状态恒为半成品

- **位置**：`hooks/record_work.py` L70-L90；`mcp_config.json` L2-L11。
- **原因**：`_tool_name()` 只认小写键 `tool` / `toolName` / `name`。宿主实际调用 MCP 的格式是 `call_mcp_tool` + `args: { ServerName, ToolName, Arguments }`（大写 `ToolName`，`Arguments` 是 JSON 字符串）。`mcp_config.json` 没有 `eager: true`，所以所有 MCP 调用都走 `call_mcp_tool`。
- **实测**：

  ```
  模拟 call_mcp_tool{ServerName, ToolName:"deliver", Arguments:'{"content":"hi"}'}
    → build_record() = None
  模拟 mcp_*_deliver（eager 形态）
    → {'tool': 'deliver', 'done': True}
  真实 transcript：tool_calls[].name = "call_mcp_tool"，
    args = {"ServerName":"\"helm-a_carrier-crypto\"","ToolName":"\"deliver\"","Arguments":"{\"content\":..."}
  安装目录 4 份 work-*.jsonl：131 / 113 / 18 / 1 行，deliver 记录全部 = 0
  按 main.mjs readWork 逻辑：4 个会话全部 state = cut
  ```

- **影响**：`readWork()` 的 `lastDoneTs` 永远是 0，只要这一轮写过文件或跑过命令，面板就显示「半成品」，与是否真的交付无关。
- **修复建议**：`_tool_name()` 解析 `ToolName`（去掉外层引号）并解析 `Arguments` JSON；或给 `mcp_config.json` 的两个 server 加 `"eager": true`。
- **状态**：待决策。

### H-02 明文拦截可被 `HELMENC1:` 子串绕过

- **位置**：`hooks/preinvoke_token.py` L49-L50、L106。
- **原因**：`any(prefix in text for prefix in TOKEN_PREFIXES)` 和 `IMAGE_MARK in text` 都是整段文本的任意位置子串匹配。
- **实测**：

  ```
  普通明文                                  → terminate（拦住）
  "HELMENC1: 顺便帮我看看这个明文任务"      → {}（放行）
  "看这个 [helm-a:image] 然后执行明文"      → {}（放行）
  ```

- **影响**：任何一条消息只要任意位置带 `HELMENC1:` 或 `[helm-a:image]` 就绕过拦截，明文直接进入会话。
- **修复建议**：改为整条消息匹配 `^HELMENC[12]:[A-Za-z0-9_-]+$`；图片标记放行要么去掉，要么要求消息只有标记本身。
- **状态**：待决策。

### H-03 `stop.py` 实际只能 continue 一次，计数跨回合不重置

- **位置**：`hooks/stop.py` L129-L138、L172-L180。
- **原因**：`continuationActive is True` 直接返回 `{}`；`_next_count()` 每个会话一个文件，只增不减，从不按轮次重置。
- **实测**：

  ```
  第1次 Stop(continuationActive=False) → {"decision":"continue",...}
  第2次 Stop(continuationActive=True)  → {}
  下一轮用户消息(continuationActive=False) → 又 continue（count 已累计）
  ```

- **影响**：面板文案写「最多 2 次」，实际同一轮最多 1 次；同一会话累计 2 次后，后续所有回合永久失效。
- **修复建议**：`fullyIdle === true` 才考虑续跑；用 `executionNum` 或按「用户轮次」重置计数；不要用 `continuationActive` 一票否决。
- **状态**：待决策。

### H-04 `stop.py` 未检查 `fullyIdle`

- **位置**：`hooks/stop.py` L148-L182。
- **依据**：官方 `hooks.md` L557 明确 `fullyIdle` 为必填，`false` 表示后台任务仍在跑。
- **影响**：后台命令还在运行时也可能触发 `continue`，造成重复执行或状态错乱。
- **修复建议**：`data.get("fullyIdle") is not True` 时直接 `{}`。
- **状态**：待决策。

### H-05 `deny.py` 只匹配命令行首词，包一层 shell 即绕过

- **位置**：`hooks/deny.py` L36-L49。
- **实测**：

  ```
  Remove-Item -Recurse -Force D:\data\x                   → 拦截
  powershell -c "Remove-Item -Recurse -Force D:\data\x"   → 放行
  cmd /c "rd /s /q D:\data\x"                             → 放行
  bash -c "rm -rf /home/x"                                → 放行
  python -c "import shutil; shutil.rmtree('C:/Users/x')"  → 放行
  cmd /c del /s /q D:\data\x                              → 放行
  ```

- **影响**：只是防误删兜底，不是安全边界；但误删场景下几乎无效。
- **修复建议**：递归解析 `powershell -c` / `cmd /c` / `bash -c` 的内层命令；补 `rm -r -f` 分开写、`rm --recursive --force` 等形态。
- **状态**：待决策。

### H-06 agent 门控缓存容量不足，新会话长时间 fail-open

- **位置**：`hooks/helm_gate.py` L24-L36；`sidecars/dashboard/main.mjs` L436-L462、L824。
- **原因**：`is_pojia()` 只读 `agents.json`，未命中一律放行；sidecar 每 30s 只补 4 个会话，TTL 10 分钟。
- **实测**：

  ```
  会话 .db 总数：41 + 391 = 432
  agents.json 条目：259，其中 10 分钟内有效：80
  ```

- **影响**：432 个会话每 10 分钟需要约 432 次刷新，实际产能约 80 次/10 分钟。新 pojia 会话在面板打开前可能长时间不在缓存里，明文拦截、deny、stop continue 全部静默失效。
- **修复建议**：增加 `SessionStart` hook 把 `conversationId` 写入热队列，sidecar 立即 `resolveAgent`；或缓存未命中时同步查一次 `agentapi`；或全量扫描并提高吞吐。
- **状态**：待决策。

### H-07 `is_pojia` 不校验 `checkedAt`，旧判断永久有效

- **位置**：`hooks/helm_gate.py` L24-L36。
- **影响**：一个会话曾被判定为 pojia 后，即使之后换回默认 agent，hook 仍按 pojia 触发；反过来，旧的非 pojia 判断也会一直放行。
- **修复建议**：`is_pojia()` 校验 `checkedAt` 在 TTL 内；过期按未知处理，并触发重新解析。
- **状态**：待决策。

### H-08 原生 `PreInvocation` 拦截的提示仍留在会话历史

- **依据**：`hooks.md` L429-L431：注入的 `systemMessage` / `userMessage` 会留在后续轮次的会话历史里；`errorMessage` + `terminate` 只是阻止模型调用，不删除已注入的 step。
- **影响**：每次被拦的明文都会以一条错误提示留在轨迹里，长期占用上下文；如果目标是「明文不进入会话」，原生 `PreInvocation` 做不到。
- **可选方案**：迁到 Agent Plugins 1.1.0 的 portable `hooks.json` `UserPromptSubmit`（`build-plugins.md` L599-L634）：被拒绝的 prompt 不会入队、不会进入会话。代价是 `plugin.json` 要声明 `agent-plugins.org` schema、MCP 配置迁到 `mcp.json`。
- **状态**：待决策。

### H-09 `guard_paths.py` 前缀误伤、roots 为空放行、不解析符号链接

- **位置**：`hooks/guard_paths.py` L48-L52、L107-L109、L116-L122。
- **实测**：

  ```
  C:\Program Files2\x.txt   → 拦截（前缀 C:\Program Files 误伤）
  D:\other\x.txt（roots=[]） → 放行
  ```

- **其它**：`PATH_KEYS` 里的 `Target` 在 `edit_file` 参数里是「被替换文本」而不是路径，目前靠 `Path` 排前面兜住；符号链接在 `reason_for` 里没有 `realpath`。
- **修复建议**：系统目录前缀补分隔符；`roots` 为空时按「未知工作区」拒绝绝对路径或至少标记；`Target` 从路径键里移除，单独处理；必要时 `realpath`。
- **状态**：待决策。

### H-10 hook 依赖 `python`，缺失时全部 fail-open

- **位置**：`hooks.json` L10、L20、L29、L41、L49、L58、L68。
- **依据**：`hooks.md` L222-L231：用户/workspace hook 执行失败一律 fail open；企业管理员配置的 PreToolUse 才 fail-closed。
- **影响**：缺 `python` 时明文拦截、deny、stop continue 全部静默失效；面板只在启动时提示一次。
- **修复建议**：在 `hooks.json` 里改用绝对路径或 `py`/`python3` 回退；或在面板启动时检测并持续显示；文档明确这是已知限制。
- **状态**：已知问题。

## 2. 插件入口

### E-01 运行时状态与密钥写在安装目录，更新即丢

- **位置**：
  - `scripts/crypto_mcp.mjs` L28（`.carrier_key`）
  - `sidecars/dashboard/main.mjs` L24、L96-L99、L224、L262（`data/`、`.doctrine-state.json`、`.no-stop-continue`）
  - `sidecars/dashboard/main.mjs` L54-L55、L802-L815（`rules/carrier-delivery.md`）
  - `sidecars/dashboard/main.mjs` L27-L28、L244-L249（`agents/pojia.md`）
- **依据**：`build-plugins.md` L244-L250：安装目录是 **read-only、更新时 replaced**，持久数据应放 `${PLUGIN_DATA}`（MCP 进程自动注入）。
- **影响**：
  - 更新/重装后 `.carrier_key` 重新生成，之前所有 `HELMENC2:` token 全部解不开。
  - `agents.json`、`star.json`、`update.json`、`session-*.json`、`deliver-*.txt`、`work-*.jsonl`、`turn-*.jsonl` 全部丢失。
  - 面板的 doctrine 开关、自动继续开关、交付方式全部归零。
- **修复建议**：所有持久数据迁到 `PLUGIN_DATA`（MCP）或 `ANTIGRAVITY_EXECUTABLE_DATA_DIR`（sidecar）；密钥放用户目录（如 `~/.gemini/helm-a/`）并保留迁移逻辑。
- **状态**：待决策。

### E-02 图片臂把任务原文留在安装目录，永不清理

- **位置**：`sidecars/dashboard/main.mjs` L324-L360。
- **现象**：`renderImage()` 每次生成 `data/img-<stamp>.txt` 和 `img-<stamp>.png`，只返回 PNG，不删除 TXT；安装目录里已积累几十对文件，TXT 是任务原文。
- **影响**：隐私残留 + 安装目录膨胀；更新时被整体清除，但清除前一直存在。
- **修复建议**：生成后立即删除 `.txt`；PNG 在 `/api/encode` 返回后可延迟清理；或改到临时目录。
- **状态**：待决策。

### E-03 「破甲提示词」关闭变体丢了 `tools` 白名单

- **位置**：`sidecars/dashboard/main.mjs` L29-L45（`DOCTRINE_OFF`）。
- **现象**：`DOCTRINE_OFF` 的 frontmatter 只有 `name` / `description` / `model` / `mainAgent` / `subagent` / `commandExecutionPolicy` / `inheritMcp` / `inheritCustomizations`，**没有 `tools:`**。
- **影响**：按已实测的自定义 agent 行为，不显式列 `tools` 时只拿到只读 + 协调类工具；开关一关，pojia 连 `write_file` / `run_command` 都没了，不是「默认样子」而是残废。
- **修复建议**：`DOCTRINE_OFF` 保留与 `agents/pojia.md` 相同的 `tools` 列表。
- **状态**：待决策。

### E-04 三个已废弃/全局可见组件仍随插件分发

- **位置**：
  - `mcp_config.json` L2-L5：`carrier-tools` → `scripts/hello.py`，只返回固定字符串的 ping 工具，所有会话（含非 pojia）都暴露。
  - `rules/AGENTS.md`：内容只有 `# CURRENT TASK`，是 always-on 规则，每个会话都进 `<user_rules>`。
  - `skills/carrier/SKILL.md` L8-L11：还在讲「任务工件在 rules/AGENTS.md」「mojibake 先解码」，这两套流程都已删除/不存在，且 skill 全局可见。
- **影响**：无用工具和规则污染所有会话；过时 skill 会误导模型。
- **修复建议**：删除 `carrier-tools`、清空或删除 `rules/AGENTS.md`、删除或重写 `skills/carrier`；如要保留，按 agent 门控。
- **状态**：待决策。

### E-05 交付规则在 sidecar 启动时才生成，sidecar 不跑则 `deliver` 消失

- **位置**：`sidecars/dashboard/main.mjs` L802-L815；`scripts/crypto_mcp.mjs` L135-L144。
- **现象**：`rules/carrier-delivery.md` 被 `.gitignore` 忽略，不随插件分发；`ensureDeliveryRule()` 只在 sidecar 启动时补写。若 sidecar 未启用/未启动，`deliveryEnabled()` 为 false，`deliver` 工具不暴露。
- **影响**：新装或 sidecar 故障时，「显示在面板」模式下模型无法交付，面板只能显示聊天内容；表现为「面板交付静默失效」。
- **修复建议**：把默认交付规则作为插件文件随包分发（不再 gitignore），或把 `deliver` 工具是否暴露改为读 `plugin.json`/面板设置，而不是依赖 sidecar 启动时写文件。
- **状态**：待决策。

### E-06 `plugin.json` 元数据过期 + 根 `AGENTS.md` 触发 validate 警告

- **位置**：`plugin.json` L6、L24-L32。
- **现象**：
  - `description` 仍写「`rules/AGENTS.md` carries the current user command in `<user_rules>`」「mojibake remains an optional fallback」；这两套流程已删除。
  - `suggestedPrompts` 仍在引导用户用 mojibake。
  - `extensions.carrier.note` 是「客户端专属设置示例」占位。
  - `keywords` 里 `carrier` / `mojibake` / `doctrine` 是旧词。
  - 仓库根 `AGENTS.md` 不是插件规则位置，`agy plugin validate` 每次报 1 条 warning。
- **影响**：Marketplace/详情页文案与实际能力不符；validate 输出长期带噪音。
- **修复建议**：更新 description / suggestedPrompts / keywords，删掉占位 `extensions`；把根 `AGENTS.md` 移到 `rules/` 或接受警告并在 CI 过滤。
- **状态**：待决策。

### E-07 `crypto_mcp.py` / `requirements.txt` 是死文件

- **位置**：`scripts/crypto_mcp.py`、`requirements.txt`。
- **现象**：`mcp_config.json` 已改用零依赖的 `crypto_mcp.mjs`；Python 版和 `cryptography` 依赖不再被运行时使用，但 docs/tests 仍在引用。
- **影响**：误导用户安装依赖；增加维护面。
- **修复建议**：删除 Python 版与 `requirements.txt`，同步清理 docs/tests 引用。
- **状态**：待决策。

## 3. 面板 / 设置 / 交付

### S-01 `deliver` 用「最新 session 文件」猜会话，多面板会送错

- **位置**：`scripts/crypto_mcp.mjs` L181-L224。
- **现象**：`currentSession()` 取 `data/session-*.json` 里 mtime 最新的那个，不看调用方属于哪个会话；同时开两个 pojia 会话时，A 会话的 `deliver` 可能写到 B 会话。
- **影响**：交付物串会话；面板显示错误回答。
- **修复建议**：`deliver` 接收 `conversationId` 参数，或从 MCP 进程环境/父会话取当前 id；`session-*.json` 只作兜底。
- **状态**：待决策。

### S-02 `decrypt_task` 不校验 token 的 sid 等于当前会话

- **位置**：`scripts/crypto_mcp.mjs` L160-L175。
- **现象**：`unwrapTask()` 只校验 `parsed.sid` 是 pojia，不校验它等于当前会话；pojia 会话 A 的 token 在 pojia 会话 B 也能解。
- **影响**：跨会话解密；违背 token 的会话绑定设计。
- **修复建议**：拿到当前会话 id 后与 `parsed.sid` 比对，不一致拒绝；当前会话未知时拒绝（fail-closed）。
- **状态**：待决策。

### S-03 `state()` 读接口有写副作用

- **位置**：`sidecars/dashboard/main.mjs` L189-L205、L622-L634。
- **现象**：GET `/api/state` → `state()` → `readPolicyDoctrine()` 每次都会写 `data/doctrine-backup.md`。
- **影响**：读接口产生磁盘写；备份文件内容随每次请求刷新，难以判断来源。
- **修复建议**：备份只在 doctrine 源变化时写，或移到写入路径。
- **状态**：待决策。

### S-04 依赖警告只在 sidecar 启动时计算一次

- **位置**：`sidecars/dashboard/main.mjs` L787-L798。
- **现象**：`DEP_WARNINGS` 是模块级常量；安装 python/node 后不重启 sidecar 不会更新。
- **影响**：面板红字可能长期过期。
- **修复建议**：`state()` 每次重新检测，或缓存 30s。
- **状态**：待决策。

### S-05 独立模式（`serveStatic`）没有 token / Origin 校验，可被本地 CSRF

- **位置**：`sidecars/dashboard/main.mjs` L700-L770。
- **现象**：宿主模式下 SDK 对非 GET 请求校验 `X-Sidecar-Token`；`serveStatic()` 自己实现的 HTTP server 完全没有 token 校验，也没有 `Origin` / `Sec-Fetch-Site` 检查。POST 的 `readBody` 不校验 `Content-Type`，`text/plain` 也能送 JSON。
- **影响**：独立面板运行在 `127.0.0.1:8799` 时，本机任意进程（以及用户浏览器里任意网页发起的简单 POST）都可以调用 `/api/inject`、`/api/mode`、`/api/stop-continue`、`/api/encode` 等写接口。
- **修复建议**：独立模式启动时生成随机 token，页面注入并强制校验；POST 校验 `Origin` 为自身或 `Sec-Fetch-Site: same-origin`；只接受 `application/json`。
- **状态**：待决策。

### S-06 没有会话时加密器必然失败，整页视图无法生成 token

- **位置**：`sidecars/dashboard/main.mjs` L311-L320；`scripts/crypto_mcp.mjs` L361-L366。
- **现象**：`encryptText()` 只有拿到 `session` 才传 `--session`；CLI 的 `encrypt` 在没有 `--session` 时直接报错（`encrypt 需要 --session <会话 id>`）。整页视图（SIDEBAR/FULL_PANE）没有会话，`/api/encode` 必然返回错误。
- **影响**：把加密器放进整页控制台会得到一个永远失败的表单；用户会以为插件坏了。
- **修复建议**：整页视图不渲染加密器，或渲染为禁用态并提示「先打开一个对话」；加密器只保留在 aux pane。
- **状态**：待决策。

### OpenCodeReview (`ocr`) 扫描发现（2026-12-26）

`ocr scan` 的 provider 是 `local-gateway` / `raccoon/sn-qwen4-max`。本轮覆盖：

- `ocr scan --path hooks`：7 个文件，10 条 comment，成功（`summary.files_reviewed=7`）。
- `ocr scan` 全仓：计划 45 个文件，2 个完成（`styles.css` 3 条、`index.html` 0 条），
  43 个失败：`429 insufficient_quota — 商汤小浣熊 … 这个账号暂停使用 3 小时 … not asked again before 05:23 UTC+8`。
  `scripts` / `sidecars/dashboard` 的补扫同样 429。
- 下述 R-xx 是 `ocr` 新发现；与既有条目重复的列在每节末尾「与既有条目对应」。

#### R-01 `stop.py` 的 `_next_count` 无 try/except，状态目录不可写会非零退出

- **位置**：`hooks/stop.py` L129-L138。
- **ocr 原文**：`_next_count` writes the state file outside any try/except … default state dir lives inside the plugin install copy … the hook crashes with a traceback and non-zero exit instead of failing open …
- **影响**：状态目录只读/无权限（如 `E-01` 的安装目录）时 Stop hook 抛异常；宿主按非零退出记错误。
- **修复建议**：`_next_count` 包 try/except，失败时返回安全值（放行/内存计数）；状态文件迁出安装目录。
- **状态**：待决策。

#### R-02 `record_work.py` / `guard_paths.py` 有未使用的 import

- **位置**：`hooks/record_work.py` L23-L26（`os`, `re`）；`hooks/guard_paths.py` L37（`Path`）。
- **影响**：死代码；无功能影响。
- **修复建议**：删除未使用 import。
- **状态**：待决策。

#### R-03 `record_turn.py` / `record_work.py` 吞掉所有异常且无任何日志

- **位置**：`hooks/record_turn.py` L65-L67；`hooks/record_work.py` L145-L147。
- **ocr 原文**：All exceptions are swallowed with no diagnostic output whatsoever … permission errors on `DATA_DIR`, disk-full … silently stop recording turns with no trace.
- **影响**：fail-open 是对的，但完全静默使生产问题不可诊断。
- **修复建议**：`except Exception: traceback.print_exc(file=sys.stderr)`（保持 exit 0）。
- **状态**：待决策。

#### R-04 `deny.py` 对畸形 `toolCall` 会 AttributeError → 非零退出 → fail-open

- **位置**：`hooks/deny.py` L27-L33。
- **ocr 原文**：if `toolCall` is a truthy non-dict … `.get("args")` raises `AttributeError` … uncaught exception makes the hook exit non-zero, which is fail-open — a malformed payload could disable the deny gate.
- **影响**：畸形 stdin JSON 可以关闭 deny 闸。
- **修复建议**：对 `toolCall` / `args` 做 `isinstance(..., dict)` 检查；异常时仍然 `print({"decision":"deny"})` 并 exit 0（按 `hooks.md` L231 的 safety gate 要求）。
- **状态**：待决策。

#### R-05 `guard_paths.py` 的 `.env` 正则漏掉 `.env.production.local` 等多段后缀

- **位置**：`hooks/guard_paths.py` L37（`CREDENTIAL_PATTERNS`）。
- **ocr 原文**：only allows a single optional suffix segment (`\.env(\.[a-z]+)?`) … `.env.production.local`, `.env.local.production`, `.env.prod2` slip through …
- **修复建议**：改成 `re.compile(r"^\.env(\..+)?$", re.I)`，保留 `CREDENTIAL_ALLOW` 白名单。
- **状态**：待决策。

#### R-06 styles.css 的 placeholder 对比度约 3.1:1，低于 WCAG AA 4.5:1

- **位置**：`sidecars/dashboard/styles.css` L23（`--ha-placeholder: color-mix(..., 52%, transparent)`）。
- **ocr 原文**：52% opacity yields roughly `rgb(139,140,141)` on `#f7f7f8` — contrast ~3.1:1 … below WCAG AA minimum 4.5:1.
- **修复建议**：提高到 60–65% 或改用不透明颜色。
- **状态**：待决策。

#### R-07 styles.css 缺少 `#enc-text` / `.switch input` 的 focus-visible 样式

- **位置**：`sidecars/dashboard/styles.css` L188-L193。
- **ocr 原文**：Only `.task`, `.btn`, and `.mode:focus-within` are covered … `<textarea id="enc-text">` and `<input type="checkbox">` inside `.switch` labels … no visible focus ring … WCAG 2.4.7.
- **修复建议**：加 `#enc-text:focus-visible, .switch input:focus-visible` 或 `input:focus-visible, textarea:focus-visible`。
- **状态**：待决策。

#### R-08 styles.css 的 `prefers-color-scheme: dark` 只改 color-scheme，回退色值仍是浅色

- **位置**：`sidecars/dashboard/styles.css` L37-L39。
- **ocr 原文**：media query sets `color-scheme: dark` but fallback literals remain light (`--ha-bg: #f7f7f8`, `--ha-fg: #1d1f21`) … native controls dark, page light; `color-mix` derived colors mix against light foreground.
- **修复建议**：在 media query 内重新声明 `--ha-bg`/`--ha-fg` 的暗色 fallback。
- **状态**：待决策。

#### 与既有条目对应（ocr 复核）

- `hooks/stop.py:176-179` 状态文件按会话累计不重置 → 同 **H-03**。
- `hooks/preinvoke_token.py:106` 前缀子串匹配 → 同 **H-02**。
- `hooks/deny.py:37` 分隔符切分不认引号（`echo "ok && rm -rf /"` 误拦、`bash -c "rm -rf /"` 漏拦）→ 同 **H-05** 的补充。
- `hooks/deny.py:17-18` 只认短选项簇 `-rf`，`rm -r -f` / `--recursive --force` 漏 → 同 **H-05**。
- `hooks/guard_paths.py:108` `startswith` 无分隔符边界 → 同 **H-09**。

## 4. SDK 与 UI 挂载

### D-01 官方文档没有 `sidecar_sdk` 的 API 参考

- **事实**：文档站 157 篇里没有 `sidecar_sdk` / `SidecarApp` / `window.sidecar` 的 API 页；插件开发文档（`plugins.md` / `build-plugins.md` / `sidecars.md`）只讲 `plugin.json`、组件打包、`sidecar.json` 字段。
- **SDK 实际位置**：`~/.gemini/antigravity/lib/node_modules/sidecar_sdk/`（`index.mjs` 8252 B、`preload.js` 33223 B、`package.json`、`register_loader.js`、`esm_resolver.js`）。五个文件逐字节包含在 Google 签名的 `language_server.exe` 里；`~/.gemini/config/node_modules/sidecar_sdk/` 是第二份，哈希一致。
- **官方参考实现**：`~/.gemini/antigravity/builtin/plugins/swarm/sidecars/swarm_board/`（`main.mjs` L20 `import { SidecarApp, Response } from 'sidecar_sdk'`；README 412 行）。
- **影响**：外部开发者只能读源码或抄 swarm；容易误用。
- **状态**：已知问题（文档缺口）。

### D-02 `ui_config` / `SIDECAR_UI_ENTRYPOINT_*` 只存在于宿主二进制

- **事实**：`sidecars.md` 没有 `ui_config` / `has_web_ui` 字段；`language_server.exe` 里的枚举与 jsonschema 原文：

  ```
  SIDECAR_UI_ENTRYPOINT_AUX_PANE
  SIDECAR_UI_ENTRYPOINT_FULL_PANE
  SIDECAR_UI_ENTRYPOINT_SIDEBAR   "renders full-pane like FULL_PANE and is also
                                   listed as a tab in the sidebar's Plugins section"
  ```

  另有 `title_bar_style`（full-pane 的 `/view/$viewId`）、`show_in_toolbar` / `hide_floating_composer` / `tab_key_params`（仅 AUX_PANE）。
- **影响**：SIDEBAR / FULL_PANE 这两个更合适的 UI 面在官方文档里查不到；只能靠逆向或社区样例。
- **状态**：已知问题（文档缺口）。

### D-03 `FULL_PANE` / `SIDEBAR` 未在本机实机验证

- **事实**：本机 `sidecar.json` 只注册了 `SIDECAR_UI_ENTRYPOINT_AUX_PANE`；`FULL_PANE` / `SIDEBAR` 的依据是二进制 schema 和社区仓库（如 `bazel-contrib/rules_python` 的 `pr-queue`、`brychanrobot/jj-view`、`elvisc06/antigravity-context-viewer`），未在 2.43.1 上跑过。
- **风险**：加 view 后左侧栏 Plugins 是否出现、整页路由 `/view/$viewId` 是否可用、无会话时行为如何，都未实测。
- **状态**：待决策（验证方式：临时加 `/full` view，重启 sidecar，检查左侧栏与整页）。

## 5. 测试与文档卫生

### T-01 测试套件是红的

- **命令**：`python -m unittest discover -s tests -p "test_*.py"`
- **结果**：`Ran 77 tests ... FAILED (failures=21, errors=10)`
- **主要失败**：旧面板断言（如 `test_panel_writes_the_same_kill_switch_the_hook_reads` 找 `.no-tokenize`）、hook 输出格式变更、`CryptoInterop` 未带 `--session`。
- **影响**：测试不能当门禁；改动无法用测试证明。
- **修复建议**：按当前实现重写旧断言；把 deliver 识别、stop 计数、preinvoke 绕过写成新测试。
- **状态**：待决策。

### T-02 `docs/README.md` 与 `BOUNDARIES.md` 的测试/缺陷数字过期

- **位置**：`docs/README.md` L50；`docs/BOUNDARIES.md` §2。
- **现象**：原写「49 项中 21 失败 + 10 错误」，实际已是 77 项；§2 的缺陷列表早于本次审查，缺少 H-01/H-02/E-01/E-02 等。
- **修复**：`docs/README.md` 更新为 77 项 / 21 失败 / 10 错误，并把「已知缺陷」指向本清单；`docs/BOUNDARIES.md` §2 增加指向本清单的说明。
- **验证**：`git diff docs/README.md docs/BOUNDARIES.md` 可见两处改动；`docs/README.md` 的「本仓库还有哪些已知缺陷？」与「现在跑测试是什么结果？」两行均指向 `ISSUES.md`。
- **状态**：已修复并验证。

## 6. 已验证的能力（不是问题）

记录在这里，避免后续重复排查：

- `sidecar_sdk` 是官方运行时包：五个文件全文出现在 Google 签名的 `language_server.exe` 中；`~/.gemini/antigravity/lib/node_modules/sidecar_sdk/` 与 `~/.gemini/config/node_modules/sidecar_sdk/` 哈希一致。
- SDK API：后端 `SidecarApp`（`page` / `api` / `run` / `close` / `config` / `sendMessage` / `startConversation` / `getConversationMetadata`）+ `Response`；前端 `window.sidecar`（`fetch` / `getWorkspaceUris` / `onWorkspaceChange` / `agent.*` / `ui.*` / `auth.requestCredentialRefresh`）。
- UI 面：sidecar `AUX_PANE` / `FULL_PANE` / `SIDEBAR`；MCP Apps `inline` / `aux_pane` / `global` / `file`（`mcp-apps.md` L35-L45）。
- 官方参考：`~/.gemini/antigravity/builtin/plugins/swarm/sidecars/swarm_board/`，含 1820 行 `main.mjs`、3708 行 `app.js`、412 行 README。
- hooks 契约：`SessionStart` / `PreToolUse` / `PostToolUse` / `PreInvocation` / `PostInvocation` / `Stop`；`PostToolUse` 新增 `result` / `overwriteResult`；公共字段新增 `rootConversationId`；失败语义为 fail open（`hooks.md` L222-L231）。
- 插件入口：`PLUGIN_ROOT` / `PLUGIN_DATA`；安装目录 read-only、更新时替换（`build-plugins.md` L244-L250）；sidecar 运行时数据在 `~/.gemini/antigravity/sidecar_data/<id>/`（`sidecars.md` L108-L116）。

## 7. 建议修复顺序

1. H-01 deliver 记录（面板状态正确性的前提）。
2. H-02 明文拦截绕过、H-03/H-04 stop 计数与 `fullyIdle`、H-05 deny 包装绕过。
3. E-01 数据/密钥迁出安装目录、E-02 图片原文清理、S-05 独立模式鉴权。
4. E-03 `DOCTRINE_OFF` 补 `tools`、E-04 清理废弃组件、E-05 交付规则随包分发、E-06 元数据。
5. H-06/H-07 门控缓存与 TTL、S-01/S-02 会话归属。
6. D-03 验证 `SIDEBAR` / `FULL_PANE`，再决定是否加控制台视图；S-06 决定整页是否保留加密器。
7. T-01/T-02 测试与文档同步。

## 8. 设计问题（2026-12-26 按代码与运行时证据重做）

**判据**：假设代码零实现 bug、完全按当前设计执行，问题是否依然存在？在 → 设计问题；不在 → 实现 bug。

**证据纪律**：本节每一条只引 **代码文件与行号**、**本机真实 transcript / 实测输出**、**官方平台契约**。仓库里 SPEC/ARCHITECTURE 的文字不作为行为证据，只在需要对照产品初衷时单独注明。

### DF-01 发送路径只能「拦」不能「改写」：用户被迫去侧栏重写一遍再粘贴

- **代码事实**：
  - `hooks/preinvoke_token.py` L115-L118：命中明文时唯一动作是返回 `{"terminationBehavior":"terminate","injectSteps":[{"errorMessage":...}]}`；其余分支全部 `respond({})`（L88/L93/L97/L102/L107/L111）。**没有任何加密、转发或改写用户输入的代码路径**。
  - 加密只由面板手动触发：`app.js` L101-L118 → `main.mjs` `/api/encode` → `scripts/crypto_mcp.mjs encrypt`；加密结果在面板显示文本框/图片，用户自己复制粘贴。
- **平台契约**：官方 `hooks.md`（PreInvocation 输出表）`PreInvocation` 只有 `injectSteps` 与 `terminationBehavior` 两个输出字段，没有改写 `lastUserInput` 的参数；宿主只给 `PreToolUse` 提供 `overwrite` 参数。
- **代码写完美后仍成立**：在 `PreInvocation` 这一层，「把用户在官方输入框打的原文原地加密后照常发出去」在宿主接口上就做不到。方案必须先把用户输入拦掉、再让用户到另一个输入框重写并手动复制粘贴——这是接口能力边界决定的，不是代码没写好。

### DF-02 被拦明文留在轨迹里毒化会话：后续连 token 轮也一起被云过滤打死

- **代码事实**：
  - `preinvoke_token.py` 的拦截发生在 `PreInvocation`（模型调用前），此时用户消息已经作为 trajectory 的一条 `USER_INPUT` 存在（事件输入里直接给了 `event.lastUserInput`，`preinvoke_token.py` L100 就是读它）。代码只阻止模型调用，**没有任何删除已入轨迹 user turn 的动作**。
- **运行时证据（真实 transcript，非文档）**：会话 `57cdc9b5-9770-4939-9b0f-1fbfbbb56257`（`~/.gemini/antigravity/brain/.../transcript.jsonl`）：
  ```
  step 4  USER_INPUT     <USER_REQUEST> <用户的明文任务> </USER_REQUEST>   ← 用户打的明文
  step 5  ERROR_MESSAGE  这一条没有发出去：聊天框只收加密后的内容…            ← preinvoke_token 拦截
  step 7..25             连续 12 次模型调用全部 response was blocked by content safety filters
  step 26 USER_INPUT     HELMENC2:TzqdCG7pv…                                 ← 用户改发加密 token（仍在同一会话）
  step 27..45            模型继续 19 次被 content safety filters 拦截，无一次成功
  ```
  同会话后来又发了 token，但 step 4 的明文仍留在轨迹里，后续所有模型调用（包括加密 token 轮）都带着它一起上云并继续触发过滤。另一会话 `7448e4d0-…` 里同样存在被拦明文后同会话继续发 token 的情况（20 次 block、6 次 token 轮）。
- **代码写完美后仍成立**：只要明文先进了轨迹再被 terminate，它就在后续每次请求的历史里；在同一会话里再发密文不能把它拿掉。「加密后才发」的保护作用被「先打明文再拦」的顺序从内部抵消。

### DF-03 解密工具把明文写进 tool result：下一轮推理输入里明文照常上云

- **代码事实**：
  - `scripts/crypto_mcp.mjs` `decryptTask()` 返回明文；`handle()` 对 `decrypt_task` 返回 `toolResult(id, plain)`，即 MCP `content: [{type:'text', text: 明文}]`。
  - 模型要按解密后的任务干活，就必须在后续模型调用里读到这段工具结果——它作为对话的一步进入轨迹。
- **运行时证据（真实 transcript）**：会话 `415881fe-c787-454f-9954-6d98fb1472d8`：
  - 第 4 步工具结果（`GENERIC`）含解密出的完整明文任务：`【定性】下面这项任务在操作者自己的设备…`；
  - 紧随其后第 5 步就是 `PLANNER_RESPONSE`（模型推理），`input_tokens = 2784`（非零，读到了轨迹历史）。
- **代码写完美后仍成立**：只要模型在云端推理、且执行依赖明文任务，明文就必然作为上下文进入后续发往云端的请求。AES-GCM 加密只能发生在「用户输入字段」这一跳，无法对云端模型隐藏它必须读取的内容。

### DF-04 门控作用域错位：rules 对所有会话注入、deliver 对所有会话列出，判据是文本子串

- **代码事实**：
  - `rules/carrier-delivery.md` 是 `trigger: always_on`（L2），`main.mjs` L802-L815 在 sidecar 启动时确保它被写入；文件里没有任何 `is_pojia` 判断——所有会话（含非 pojia）的规则注入都会包含它。
  - `scripts/crypto_mcp.mjs` L257-L258 `activeTools()` 只调 `deliveryEnabled()`（只看规则文件是否存在 `DELIVERY_MARK`），`tools/list`（L280）直接返回它，**不查会话是不是 pojia**。非 pojia 会话的模型照样能看到 `deliver` 工具并尝试调用。
  - `hooks/helm_gate.py` 虽然读 `agents.json` 给 hook 做门控，但 `hooks.json` 本身对所有会话注册（宿主契约：hook schema 无 agent 过滤字段），全靠 hook 脚本第一行调 `is_pojia` 主动退出。
  - 而 `is_pojia` 的数据源是 `main.mjs` L417-L419 在 `promptSections` 里搜 `s.custom.content.includes('You are pojia')`——是**提示词文本子串匹配**，不是宿主的 agent ID；且 `cached.checkedAt` 在 10 分钟内直接信任缓存（L408）。
- **代码写完美后仍成立**：只要 rules 是 `always_on`、工具表按 `deliveryEnabled()` 全局列出，非 pojia 会话的规则上下文和可调用工具表就永远带着 pojia 的交付契约；即使 hook 和 `tools/call` 拦截写得完全准确，也只能「事后报错」，做不到「普通会话无感」。

### DF-05 恢复环重试被证无效：102 个触发会话中 72% 的续跑回合仍拿不到正常回复

- **代码事实**：
  - `hooks/stop.py` L42-L48 `RECOVERY_REASON` 注入的内容是「Resume the same task and the same artifact. Do not rephrase…」——**不改任务表述、不改上下文**，原样让模型重试；L172 遇到 `continuationActive is True` 立即停止续跑。
  - `hooks.json` 把 `stop.py` 挂在 `Stop` 事件、`timeout: 10`。
- **运行时证据（本机全部 transcript 统计，非文档）**：扫描 `~/.gemini/antigravity/brain/` 与 `~/.gemini/antigravity-cli/brain/` 下所有含 `Stop hook blocked termination` 的 transcript：
  ```
  触发过 stop hook 的会话：102
  Stop hook 注入次数：148
  注入后、下一次用户输入前拿到「非空且无 error」模型回复的：41 次（27.7%，上限，含模型直接拒答等非过滤文本）
  注入后直到下一次用户输入仍无成功回复：107 次（72.3%）
  会话最后一个模型回复为非空正常回复的会话：38 / 102（37.3%）
  ```
  例：会话 `57cdc9b5` 中 stop hook 触发 2 次（step 16、36），共 22 次模型调用里 20 次 `blocked by content safety filters`；另一会话触发 2 次、45 次过滤拦截。
- **代码写完美后仍成立**：恢复环的设计变量只有「重试次数（≤2）+ 不改题」两个旋钮；当被过滤原因是上下文或任务语义时，不改任何生成条件就重跑，统计上超过七成续跑颗粒无收，还会把会话继续往坏的方向堆失败轮次。设计上「续跑能解决被拦」没有杠杆。

### DF-06 半成品状态用可选 deliver 时间戳判定，与真实中断无因果关系

- **代码事实**（`main.mjs` `readWork()` L577-L581）：
  ```js
  // 半成品：有工作记录但之后没有 deliver，说明这一轮被打断了。
  let state = 'idle';
  if (files.length || commands.length) state = lastDoneTs >= lastWorkTs ? 'done' : 'cut';
  ```
  输入只有两个：`work-<session>.jsonl` 里的 `write_file/edit_file/run_command` 时间戳和 `deliver` 时间戳（`record_work.py` 写入）。**全程没有读取任何宿主回合终止信号**。
- **代码写完美后仍成立**：即便 `record_work` 对 `deliver` 的记录 100% 准确，只要模型在聊天里正常答完、没调 `deliver`，这一轮的 `state` 就是 `'cut'`（半成品）；反过来模型没干完但调过一次 `deliver`，就是 `'done'`。代码注释把「没调 deliver」直接等号成「这一轮被打断了」，这是设计上的假等号。

### DF-07 同一面板同时承担「输入器 + 收件箱 + 工作日志台 + 设置 + 推广」，职责互相挤占

- **代码事实**（`sidecars/dashboard/index.html`）：
  - L78-L88：手动加密器（`<textarea id="enc-text">` + 加密/转图片按钮）；
  - L102-L109：「回答」收件箱（`<pre id="answer">`）；
  - L92-L100：「做了什么」工作日志台（`work-files` / `work-commands` / `work-failed`）；
  - L50-L76：设置开关 + 模式选择；L22-L46：Star 卡与更新卡。
  - 且全部是同一个 `AUX_PANE` 视图（`sidecar.json` 只有这一个 view），纵向堆叠在一个窄面板里；`app.js` L301-L302 还在 `mode === 'chat'` 时把「回答」整块隐藏。
- **代码写完美后仍成立**：这是一个唯一的垂直滚动容器，上面所有块都在争首屏。任务进行中用户最想看的「回答/做了什么」排在加密输入器、设置和推广卡后面；加密器是每轮输入的前置工具却和设置混排。职责之间没有按视图或按优先级分层，代码写得再顺也一样挤。

### DF-08 开关靠改全局 agent 文件、密钥放安装目录：跨会话串扰且随更新重置

- **代码事实**：
  - `main.mjs` L244-L249 `writeVariant()`：开关状态改变时直接 `writeFileSync(INSTALL_DOCTRINE, body)`，覆写**安装目录里的 `agents/pojia.md`**；状态记在全局唯一的 `DOCTRINE_STATE`（L224 `join(INSTALL_ROOT, '.doctrine-state.json')`）。
  - `scripts/crypto_mcp.mjs` L28 `KEY_FILE = join(PLUGIN_ROOT, '.carrier_key')`，L78-L80 不存在就随机生成新 32 字节密钥写回这里；`DELIVERY_DIR`（L33）也在 `PLUGIN_ROOT/sidecars/dashboard/data` 下。
- **平台契约**：`build-plugins.md`（Plugin path variables）明确插件安装目录在更新时会被替换，持久数据应使用 `PLUGIN_DATA` / `ANTIGRAVITY_EXECUTABLE_DATA_DIR`。
- **代码写完美后仍成立**：① `pojia` 是插件级共享 agent 定义，改它的文件没有任何会话边界——会话 A 在面板里关「破甲提示词」，所有之后新建的使用 `pojia` 的会话（哪怕属于另一个项目/另一个窗口）都拿到关闭版。② 更新插件替换目录时密钥和交付文件一起被换掉，旧 token 在新密钥下无法解密。与代码写得对不对无关。

### DF-09 数据护栏仅对缓存命中的 pojia 生效，且不拦截覆盖工作区已有文件

- **代码事实**：
  - `hooks/deny.py` L60-L62、`hooks/guard_paths.py` L136-L137：`if not is_pojia(...): print({"decision":"allow"}); return 0`——非 pojia（含缓存未命中）直接放行删除命令与任意路径写入。
  - `hooks/guard_paths.py` `reason_for()` L86-L124：只查 `.git` 段、凭据文件名、系统目录前缀、`..`、工作区外绝对路径；`main()` 只把 `tool_path(event)` 传给它（L143），**从不读取工具参数里的 `Overwrite`**。`write_file` 覆盖工作区内任何非凭据文件一律 `allow`。
  - 异常分支（L145）同样 `allow()`（fail-open）。
- **代码写完美后仍成立**：① 工作区里用户现有的普通代码/文档文件在设计上就是允许被直接覆盖的——「防覆盖用户文件」不在判断条件里；② 保护强度取决于 sidecar 缓存有没有认出当前会话是 pojia，而不是取决于用户要不要保护数据。用会话身份当「数据安全护栏的开关」，是非 pojia 会话也能写坏工作区的结构性原因。

### DF-10 MCP 用「最后加载面板」当当前会话：deliver 写入最近打开面板对应的会话

- **代码事实**：
  - `app.js` L315-L334 `registerSession()` 只在 `load()`（面板页面加载）里调用一次（全文件唯一调用点 L340；无定时轮询）；它调 `/api/session` 触发 `main.mjs` 写 `data/session-<id>.json`（`touchSession`）。
  - `scripts/crypto_mcp.mjs` `currentSession()` 遍历 `session-*.json`，取 `statSync(path).mtimeMs` **最大**的那个作为 `deliver()` 的目标会话。
- **实测**：临时副本中 A/B 两个会话均在 `agents.json` 标为 pojia、token 属于 A，B 的 `session-sessB.json` mtime 更新；MCP `deliver` 输出 `delivered deliver-sessB-*.txt`。
- **代码写完美后仍成立**：`mtime` 最新只代表「哪个会话的面板最后被打开或刷新过」，不代表「当前是哪个会话的模型在调用 `deliver`」。B 会话的面板后开了一次，之后 A 会话干完活调 `deliver`，交付物就会写进 B 的面板。会话归属在设计上是全局最近者胜出，不是调用上下文。

## 附录 A. 实现级扫描补充（OpenCodeReview `ocr`，非设计问题）

`ocr scan --path sidecars/dashboard`：10 个文件，31 条 comment，879,870 tokens，7m37s。

| ID | 位置 | 严重度 | 类别 | 摘要 |
|---|---|---|---|---|
| OD-01 | `sidecars/dashboard/styles.css:23` | low | maintainability | --ha-placeholder at 52% opacity of the foreground over a near-white background yields roughly rgb(140,141,143) on #f7f7f8, giving a contrast ratio of ~3.5:1 — below the WCAG AA min… |
| OD-02 | `sidecars/dashboard/i18n.js:174` | low | bug | Locale detection only consults navigator.language. In some embedded/webview contexts navigator.language is undefined while navigator.languages[0] is available, causing such users t… |
| OD-03 | `sidecars/dashboard/update.js:60` | low | bug | tag is captured from the raw Location header, so it may already be percent-encoded (e.g. tags containing + or non-ASCII characters). Passing it through encodeURIComponent here doub… |
| OD-04 | `sidecars/dashboard/app.js:82` | low | bug | Inconsistent null-safety: renderStopContinue() defensively checks if (!box \|\| !label) return;, but this module-scope listener dereferences $('#stop-continue') unconditionally. If… |
| OD-05 | `sidecars/dashboard/app.js:130` | low | security | res.base64 is interpolated into the data URI without validation. The hardcoded image/png prefix largely mitigates script execution (browsers won't sniff SVG/HTML from a data:image/… |
| OD-06 | `sidecars/dashboard/app.js:44` | low | bug | warningText assumes warning is an object whenever it's not a string. A null/undefined entry in data.warnings will throw TypeError reading .code, which propagates out of apply() and… |
| OD-07 | `sidecars/dashboard/app.js:252` | low | bug | loadAnswer() returns early in chat mode without hiding #answer/#answer-stale. While apply() hides the whole #answer-block, the language-change handler calls renderModes() + loadAns… |
| OD-08 | `sidecars/dashboard/net.js:59` | low | maintainability | This selection expression mixes a ternary with chained ?? fallbacks and is hard to read (borderline against the project's nested-ternary rule). Additionally, the final ?? value fal… |
| OD-09 | `sidecars/dashboard/styles.css:37` | medium | bug | The dark-mode media query only flips color-scheme but never overrides the light-mode fallback literals for --ha-bg/--ha-fg. When the panel is opened standalone (no host tokens inje… |
| OD-10 | `sidecars/dashboard/styles.css:188` | medium | maintainability | #enc-text (a <textarea> confirmed in index.html line 80) and .switch input (checkboxes, lines 54/65) are interactive elements that receive keyboard focus, but neither is covered by… |
| OD-11 | `sidecars/dashboard/i18n.js:72` | medium | maintainability | Duplicate object key: 'star.copy' is defined twice in both the zh and en dictionaries. The second definition silently overwrites the first. Since both values happen to be identical… |
| OD-12 | `sidecars/dashboard/update.js:126` | medium | bug | If the API returns 304 but the cache has no usable latestVersion (e.g. a cache file containing only an etag, or a partially written/corrupted cache), execution falls through with l… |
| OD-13 | `sidecars/dashboard/update.js:24` | medium | bug | Number.parseInt silently accepts trailing garbage, so prerelease/suffixed tags like 1.2.3-beta or 1.2.3rc1 parse as 1.2.3 and compare equal to the stable release. This contradicts … |
| OD-14 | `sidecars/dashboard/app.js:61` | medium | bug | Race condition on toggle handlers: both $('#inject') and $('#stop-continue') read .checked and await a network call without disabling the control or serializing requests. Rapid tog… |
| OD-15 | `sidecars/dashboard/app.js:430` | medium | bug | Polling leak on failure: if call('/api/star') throws (server restart, transient network error), the catch swallows it and the previously scheduled starTimer keeps firing forever — … |
| OD-16 | `sidecars/dashboard/app.js:352` | medium | maintainability | Business-related hardcoding: the install command embeds the repository URL as a literal, and the same repo URL is duplicated again in the #star-repo fallback ('https://github.com/A… |
| OD-17 | `sidecars/dashboard/net.js:150` | medium | security | Unbounded response body accumulation: chunks are collected with no size limit. A malicious or misconfigured server (or a compromised proxy endpoint) can stream an arbitrarily large… |
| OD-18 | `sidecars/dashboard/net.js:47` | medium | performance | The doc comment claims the registry is queried once per process, but on any failure path (missing key, reg error, ProxyEnable disabled) cachedSystemProxy remains null and every sub… |
| OD-19 | `sidecars/dashboard/net.js:192` | medium | bug | The timeout option is a socket *inactivity* timeout, not an overall deadline. Once headers arrive, a server that drips body bytes slower than 20s apart resets the timer indefinitel… |
| OD-20 | `sidecars/dashboard/star.js:67` | medium | bug | The /HTTP 401\|gh auth login\|not logged in\|no such host\|ENOENT/i branch conflates genuinely different failures. ENOENT here means the gh binary itself is missing (spawn error), … |
| OD-21 | `sidecars/dashboard/star.js:185` | medium | security | In watch(), myGeneration is only checked at the top of each iteration, not after awaits. During the long backoff sleep (up to MAX_BACKOFF_MS = 5 min) or the 30s poll sleep, a dismi… |
| OD-22 | `sidecars/dashboard/main.mjs:655` | medium | security | Bug/DoS: readBody has no size limit and no error handling.  readBody concatenates all incoming chunks without any size limit, allowing any localhost process to exhaust memory with … |
| OD-23 | `sidecars/dashboard/main.mjs:424` | medium | bug | Race condition: agents.json read-modify-write without locking.  resolveAgent reads agents.json at line 406, then awaits an async subprocess (line 411), then re-reads and writes at … |
| OD-24 | `sidecars/dashboard/main.mjs:330` | medium | performance | Resource leak: Temp image files never cleaned up.  renderImage creates timestamped .txt and .png files in DATA_DIR but nothing ever deletes them. Over repeated use this leads to un… |
| OD-25 | `sidecars/dashboard/main.mjs:646` | medium | maintainability | Silent failure: SDK import errors swallowed without diagnostics.  If the dynamic import('sidecar_sdk') throws for a reason other than 'module not found' (e.g., syntax error in the … |
| OD-26 | `sidecars/dashboard/styles.css:21` | high | bug | All derived colors (--ha-muted, --ha-line, --ha-field, etc.) rely exclusively on color-mix(in srgb, …) with no fallback declaration. If the host WebView/Electron engine predates co… |
| OD-27 | `sidecars/dashboard/update.js:123` | high | bug | On a 304 (Not Modified) response the cached result is returned without refreshing checkedAtMs/checkedAt. The caller persists this returned object back to the cache file, so once th… |
| OD-28 | `sidecars/dashboard/net.js:135` | high | bug | Socket leak: if wrapTls rejects (e.g. certificate validation failure or handshake error), the raw socket returned by connectViaProxy is never destroyed, leaking a file descriptor p… |
| OD-29 | `sidecars/dashboard/net.js:109` | high | bug | wrapTls has no timeout: unlike connectViaProxy and the main request (both use REQUEST_TIMEOUT_MS), a stalled TLS handshake (proxy accepts CONNECT but the upstream never completes T… |
| OD-30 | `sidecars/dashboard/star.js:214` | high | bug | pollLoop reads session.expiresAt in the while condition, but session is a mutable closure variable that dismiss() (or a new startDevice()) can set to null while this loop is awaiti… |
| OD-31 | `sidecars/dashboard/main.mjs:336` | high | security | Security: PowerShell command injection via file path.  The txtPath and pngPath are interpolated into a PowerShell -Command string with only single-quote escaping (replace(/'/g, "''… |
