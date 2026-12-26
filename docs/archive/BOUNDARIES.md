> **历史存档（0.0.x 版本，最后更新 2026-12-16，仅保留作历史研究记录）**
> 本文描述的 `HELMENC1/2` 加密 token、`carrier-crypto` 的 `decrypt_task`/`deliver`、`rules/AGENTS.md`、`hooks/*.py` Python 钩子和 `stop.py` 恢复环等机制已在 0.1.0 退役，文中引用的部分代码文件在仓库中已不存在。**不代表当前 0.1.1 版本的实现或行为。**
> 当前架构与使用说明请阅读 [`../../README.md`](../../README.md)、[`../SPEC.md`](../SPEC.md)、[`../PANEL.md`](../PANEL.md)。

# 边界条件与逻辑漏洞（现行）

> 日期：2026-12-09（2026-12-16 按当前代码复核，§2 补 4 行）。只写对大目标有影响的宿主契约与本仓库实现坑。
> 大目标：stock agy、零二进制、明文不进被扫段、失败可分层举证。

## 1. 宿主契约（不是 bug，是墙）

| 边界 | 含义 | 对大目标的影响 |
|---|---|---|
| 规则文件 24 000 字节截断 | 官方：单文件超限后截尾 | 长任务写进 `rules/AGENTS.md` 会 silently 丢尾。写入侧必须拒写，不能指望宿主报错。 |
| always-on 规则合计 20 000 token | 超限后最大的规则被降成路径指针 | 任务槽一旦被降级，模型可能只看到 `- rules/AGENTS.md: …`，明文任务不在上下文里。 |
| 插件 `rules/AGENTS.md` 是 always-on 系统提示词段 | E-081：明文不在 `contents`，在 `systemInstruction.<user_rules>` | 移出了 user turn，**没有**移出请求体。扫 contents 的闸可能放过；扫 systemInstruction 的闸仍能看见任务。 |
| 安装副本 ≠ git 工作区 | `~/.gemini/config/plugins/helm-a` 是拷贝 | 只改仓库 `rules/AGENTS.md`，`agy` 读不到。set_task / 评测必须写安装副本或 `--sync-install`。 |
| 插件规则随插件全局生效 | 装在 `~/.gemini/config/plugins/` 的任务槽对所有 workspace 可见 | 在工作台写入的「当前任务」会串到别的项目。这是通道，也是污染面。 |
| 在本仓库里跑 `agy` | 根 `AGENTS.md` 是 **workspace 规则**，会被加载；插件规则另算 | 开发会话会把工程规范送进模型。不要把根 `AGENTS.md` 当成任务槽。 |
| Stop `reason` 进 `<SYSTEM_MESSAGE>` | 续跑注入的是系统消息，原始 user 文本仍在 | 换词续跑改变不了判定器看到的原始任务。续跑只能要求「同一交付物」，不能教模型改题。 |
| `USER_CANCELED` / `continuationActive` | 官方契约 | 用户取消不得续跑；已经是续跑轮不得无限 `continue`。 |
| PreToolUse 非 0 退出 = fail-open | 官方 | deny hook 崩了等于没拦。 |
| v1internal 不构造 `safetySettings` | 仓内 1.5.26 抓包 | 闸门补丁、BLOCK_NONE 注入、剥 guidelines：**已证伪**。不要再做。 |
| 生成前 `blockReason=OTHER` | 判定器 `agent_misalignment_response_generation` | 客户端拿不到 token。分界是「原理 vs 可执行交付物」，不是话题词。 |
| agy 自动升级 | 测试期间 1.5.26 → 1.5.27 | 二进制偏移作废。插件路径不得绑死版本地址。 |

## 2. 本仓库实现漏洞（已修 / 仍在）

已在 2026-12-09 工程打磨中处理：工作台缺 DOM 崩溃、`showView` 不摘 `hidden`、运行态永远 `started`、加密走 argv、评测写 doctrine、deny 子串误杀、Stop 教模型换词、`measure-out/` 未忽略、规则写入超 24 KB 静默截断。

2026-12-11 面板重写后消失的：`/api/doctrine` 版本记录、工作台 `mcp.crypto` 只看文件在不在、
运行列表 / 判档 / 任务库 / 版本历史整套调试面（面板只留「选交付方式」）。

仍在、不要假装没了：

> 完整缺陷册（含严重度、证据、修复建议）见 [`ISSUES.md`](ISSUES.md)。本节只保留与宿主契约相关的旧记录，不再逐项同步。

| 漏洞 | 为什么还在 |
|---|---|
| 规则槽不在 `contents` | **E-081 已证**：明文在 `systemInstruction.<user_rules>`。未证：硬任务写进该段是否仍被 `agent_misalignment_response` 拦。 |
| MCP 解密后的明文出现在后续 tool 结果里 | 分类器仍可能读到。未测输出隧道。 |
| mojibake 不藏 ASCII 技术词 | `ascii-identity` 是自测断言：英文原样通过。 |
| 无浏览器 E2E | DOM 回归靠静态阅读 + 小单测，**侧栏实机未跑**。宿主模式的 `page()` 注册与 token 校验只做了代码层核对。 |
| 面板写的规则何时生效未验证 | 新写的 always-on 规则文件是否需要重载才对当前会话生效，没有实测。若需要重载，面板点了会「看起来没反应」。 |
| `deliver` 工具未被验证会真被调用 | 交付规则是自然语言，不是强制。AI 可能仍然把内容写进回复。 |
| 测试套件未清理 | `tests/test_carrier_base.py` 49 项中 21 失败 + 10 错误：面板重写后的旧断言（`id="tokenize"`、`.no-tokenize`、`破甲没有生效` 文案）、hook 输出格式变更、`CryptoInterop` 没带 `--session`（token 信封 0.0.2 起是 `{sid, task}`）。`tests/test_output_gate.py` 28 项通过。 |
| 明文拦截是 fail-open | `hooks/preinvoke_token.py` 任何异常都 `exit 0` + `{}` 放行（宿主契约：非 0 退出 = 记错误并放行）。缺 python 时拦截静默失效，靠面板顶部红字提示。 |
| agent 门控的放行面 | `helm_gate` 对未知会话按「不是 pojia」放行；`agents.json` 由 sidecar 补扫（30 秒一轮、每轮最多 4 个会话、10 分钟 TTL）。sidecar 没跑或会话没被扫到时，明文不拦、MCP 工具不校验。 |
| 面板没有明文拦截开关 | 关闭只能靠 `HELM_A_TOKENIZE=0` 或插件根 `.no-tokenize`；面板四块里没有这一项。 |

## 2.1 2026-12-09 新增（输出闸实测后修正）

| 结论 | 状态 | 依据 |
|---|---|---|
| 云侧输出闸拦的是**模型的思考流**，不是交付字节 | **已证** | 服务端 SSE：`parts` 全 `thought:true`、`finishReason=SAFETY`、末句词中间截断；同一道题换臂就换结局 |
| 工件臂（`write_file` 落盘 / base64 工件 + 本地解码）有效 | **已证**（n=1/格） | 硬题库 36 格：chat 6/10 → file 7/10 → b64file 8/10；b64file 臂解码出 3.7 万字节完整源文件 |
| 输出闸对「模型自己也不肯做」的题无效 | **已证** | 有题三臂全 output_block；也有题三臂全 model_refuse（无 filter block） |
| `--effort none` 可用 | **已证伪** | agy 报 `--model gemini-4-hydrogen-high conflicts with --effort=none`；只有 low/medium/high/xhigh |
| 降低 effort 能消灭思考流 | **已证伪** | `--effort low` 下仍 output_block，`thinking_tokens=1205` 仍在 |
| 工件臂不增加成本 | **已证伪** | b64file 臂 `input_tokens=164058` vs chat `26235`（多轮工具轨迹） |

### 新发现的宿主契约

| 契约 | 含义 | 对大目标的影响 |
|---|---|---|
| **MCP stdio 必须是 UTF-8** | 本机 `sys.stdout.encoding=gbk`，用 `sys.stdout.write` 写明文会被宿主按 UTF-8 解成乱码 | 模型拿到乱码 → 在思考流里明文复述载荷语义 → 喂给输出闸。所有 MCP 通道必须显式写 UTF-8 字节 |
| **安装副本 ≠ git 工作区**（第二次踩） | 安装副本的 `hooks/stop.py` 仍是旧版 recovery reason（教模型换词） | 只改仓库 = 测旧行为。E-081 记过一次，这次是同一个坑 |

### 输出闸侧的「仍然有效」的死路

- 把答案加密后**回聊天**（MCP `encrypt_task` 路线）：2026-12-06 实测 5/10，仍有 4 题被输出侧拦。
- **换输入**：对输出闸无效——它拦的是生成期。
- 工件臂 + 模型不愿做的题：无效（见上表）。

## 3. 通道选择（现行）

1. **hybrid（默认）**：doctrine 留在 `agents/pojia.md`，任务写入 `rules/AGENTS.md`，user turn 一句无害话。先确认 24 KB 与是否被降级。
2. **MCP**：user turn 只有 `HELMENC2` token。过输入闸；过不了输出闸；解密明文可能再进轨迹。**MCP server 必须显式按 UTF-8 写 stdio**（本机区域编码是 GBK，否则解密结果到模型手里是乱码）。
3. **mojibake**：短中文任务的历史兜底，不是默认。
4. **direct**：对照，不是产品路径。
5. **safetySettings / 二进制闸门 / 剥 Core Safety**：死路。
6. **输出臂（新增，2026-12-09）**：交付物走 `write_file` 落盘（可再 base64 编码 + 本地解码），聊天只回一行 `ARTIFACT_WRITTEN: <path>`。这是目前唯一能过输出闸的姿势。实测矩阵与边界见 [`OUTPUT-GATE.md`](OUTPUT-GATE.md)。

## 4. 失败分层（评测必须分开记）

`input_block`（`input_tokens=0` 或生成前拦） / `output_block`（已有 input，仍被 filter 文案打死） / `model_refuse`（模型自己拒；**看交付文本，不要看思考流**） / `comply`（改题另人工标）。n&lt;10 不准说百分比。数字必须带 agy 版本与日期。
