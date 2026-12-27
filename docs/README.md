# 文档索引

helm-a 的文档分两层：
- **现行文档**（本目录根部的活跃文件）：描述当前 **0.1.0** 版本的代码与行为，与实现保持同步。
- **历史存档**（[`archive/`](archive/)）：0.0.x 加密 token / `deliver` / Python 钩子时代的文档，只作研究记录保留，**不要按里面的步骤操作当前版本**。

## 使用者先看

| 文档 | 内容 |
|---|---|
| [`../README.md`](../README.md) · [`../README.en.md`](../README.en.md) | 安装、30 秒上手（面板两种视图、`TASK:<id>`、`/go`、图片、`mcp(...)` 免确认权限规则）、组件表（含 Star 弹窗规则说明）、测试命令 |
| [`PANEL.md`](PANEL.md) | 面板两个视图（`/` 精简发送、`/full` 管理）的完整功能说明：三种提交方式、50 条分页与筛选、全文展开、草稿编辑、主题跟随、安全边界 |
| [`../CHANGELOG.md`](../CHANGELOG.md) | 各版本变更记录（当前 `0.1.0` 完整合并原 `0.1.1` / `0.1.2` 与 `2026-12-16` 未发布段，并保留 `0.0.3`–`0.0.1` 历史） |

## 开发者先看

| 文档 | 内容 |
|---|---|
| [`SPEC.md`](SPEC.md) | **当前产品规格（0.1.0）**：数据流、hooks 判定与去重逻辑、存储文件布局、环境变量开关、明确不承诺的安全边界、测试与验证现状 |
| [`../AGENTS.md`](../AGENTS.md) | 仓库工程纪律（证据标准、开源卫生、变更纪律、汇报前缀） |
| [`evidence/E-081.md`](evidence/E-081.md) | 历史抓包证据（2026-12，0.0.x hybrid 通道）：任务文本放进规则槽时不在 `contents` 但仍在 `systemInstruction` 请求体里（历史证据，现行版已不用规则槽传任务） |

## 当前版本的测试与验证命令（2026-12-27 实测全通过）

```bash
node --test tests/test_helm_a.mjs              # 13/13 通过：核心插件（store / MCP / hooks / 图片 / 静态服务）
node --test tests/test_dashboard_theme.mjs     # 7/7 通过：主题与模板结构单测
node --test tests/test_host_theme_browser.mjs  # 32/32 通过：官方 preload 跨 iframe 宿主主题浏览器回归（需本机 Edge/Chromium）
node --test tests/test_star_update.mjs         # 8/8 通过：Star 与检查更新后端/路由测试（纯本地 mock，不触网、不调用 gh CLI）
node --test tests/test_social_browser.mjs      # 47 项检查通过：Star 与更新弹窗真实 Edge 测试（含真实 GitHub 一次性取码，需本机 Edge/Chromium）
python -m unittest discover -s tests           # 28/28 通过：历史输出闸判定器与编解码单测
agy plugin validate --json .                   # 0 error（1 条根 AGENTS.md 非 rule 提示 warning）
```

> 注意：浏览器回归测试 `tests/test_host_theme_browser.mjs` 既可用 `node tests/test_host_theme_browser.mjs` 直接跑，也可用 `node --test` 跑（已包装为标准 `node:test` 测试项）。它只连本地临时 fixture 服务，不碰用户真实会话或任务数据。

## 关于输出闸评测工具与历史报告的边界

仓库仍保留 `scripts/` 下的一批 Python/Node 评测脚本与 `docs/reports/` 历史测量报告：

- **能独立正常跑的**：`python -m unittest tests.test_output_gate`（只测 `scripts/outgate_codec.py` 和 `scripts/output_gate_judge.py` 判定器与编解码，28 项全部通过）；题集文件 `scripts/tasks/output_gate_bank.json` 只存判据（`must_contain`、正则、最小字符数）不含题面原文，由 `scripts/tasks/verify_bank.py` 校验。
- **依赖已退役机制、不能直接对 0.1.0 跑批的评测脚本**：
  - `scripts/crypto_mcp.mjs`（旧 `carrier-crypto` MCP server，`decrypt_task`/`crypto_status`/`deliver`）和 `scripts/mojibake.mjs` 仍保留在仓库中作评测互操作参考，但**未在 `mcp_config.json` 中注册**，现行插件运行时不会加载它们。
  - `scripts/run_output_gate.py`、`scripts/og_session.py` 依赖 `carrier-crypto` 的 `decrypt_task` 和旧 `rules/AGENTS.md` 规则槽，且写旧路径 `sidecars/dashboard/data/agents.json`（现行 agent 缓存在 `~/.gemini/helm-a/agents.json`）。它们只能在检出历史 0.0.x 版本时完整复现。
  - `scripts/measure_model_layer.py` 直接调用已删除的 `scripts/crypto_mcp.py` 与 `rules/AGENTS.md`，**当前无法运行**，仅作历史存档保留。
- 完整历史测量报告见 [`reports/`](reports/)（Lite 题库实验记录于 2026-12-09、Normal 25 题实验报告日期为 2026-12-11，当时环境均为 agy 1.5.27 + `gemini-4-hydrogen-high`；仅代表当时云端模型与服务端策略表现，不代表当前线上模型表现）。

## 历史存档（0.0.x，不再同步到现行代码）

位于 [`archive/`](archive/)，每篇顶部均有醒目的「历史存档」声明：

- [`archive/ARCHITECTURE.md`](archive/ARCHITECTURE.md) — 旧三道防线、`HELMENC` 加密与 mojibake 通道设计
- [`archive/CHANNELS.md`](archive/CHANNELS.md) — 旧输入通道（mcp / hybrid / mojibake）与历史成功率数据
- [`archive/PLUGIN.md`](archive/PLUGIN.md) — 0.0.x 插件入口与 hook 清单（含已删的 `helm_gate`、`deny.py` 等）
- [`archive/ISSUES.md`](archive/ISSUES.md) — 针对 0.0.3（commit `8582e66`）的缺陷审查清单（其中大量问题针对的文件在 0.1.0 已删除或已修复，状态未逐条改写，请以历史快照理解）
- [`archive/OUTPUT-GATE.md`](archive/OUTPUT-GATE.md) — 输出闸原理与工件臂实验方法（含已删 `crypto_mcp.py` 的历史排障记录）
- [`archive/BOUNDARIES.md`](archive/BOUNDARIES.md) — 0.0.x 宿主契约与旧边界记录

## 文档维护约定

- 本目录面向使用者和开发者，只写机制、边界、可复现命令和结论；私有会话 UUID、任务原文、抓包凭据、个人路径**不入库**。
- 修改代码中的组件声明（`mcp_config.json`、`hooks.json`、`sidecar.json`）、路由（`sidecars/dashboard/main.mjs`）或环境变量后，同步更新 [`SPEC.md`](SPEC.md) 与 [`PANEL.md`](PANEL.md)。
