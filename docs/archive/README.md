# 0.0.x 历史文档存档

本目录存放 helm-a **0.0.x**（加密 token `HELMENC1/2` + `carrier-crypto` MCP + Python hooks + `deliver` 交付链路时代）的设计文档、问题清单与边界记录。

> **重要：这些文件不再与当前代码同步。**
> 0.1.0 起产品已改为无密钥本地短 ID（`TASK:<id>`）+ `helm-task` MCP（`get_task` / `read_draft`）+ 两个 Node 钩子（`session_start.mjs` / `prompt_guard.mjs`）+ 面板直接发送 / 草稿 `/go` / Windows 图片渲染。
> 本目录文档中提到的 `rules/AGENTS.md`、`hooks/*.py`、`scripts/crypto_mcp.py`、`deliver` 等文件或工具在仓库中已经删除；保留在 `scripts/` 下的 `crypto_mcp.mjs`、`run_output_gate.py`、`measure_model_layer.py` 等旧评测脚本也已不能作为当前插件的默认运行链路使用。

想了解**当前版本**（0.1.1）：
- 快速上手：[`../../README.md`](../../README.md)（[English](../../README.en.md)）
- 面板说明：[`../PANEL.md`](../PANEL.md)
- 现行产品规格与边界：[`../SPEC.md`](../SPEC.md)
- 文档总索引：[`../README.md`](../README.md)
- 各版本退役与变更明细：[`../../CHANGELOG.md`](../../CHANGELOG.md)

## 目录内容

| 文件 | 原始内容 | 备注 |
|---|---|---|
| [`ARCHITECTURE.md`](ARCHITECTURE.md) | 旧架构：输入加密 token、模型 doctrine、输出 `deliver` 三道替换面 | 最后更新 2026-12-16 |
| [`CHANNELS.md`](CHANNELS.md) | 旧输入通道（mcp / hybrid / mojibake）与历史实验通过率 | 最后更新 2026-12-16 |
| [`PLUGIN.md`](PLUGIN.md) | 0.0.x 插件清单、hook 分组、`helm_gate` 门控与 MCP 工具暴露 | 最后更新 2026-12-16 |
| [`ISSUES.md`](ISSUES.md) | 针对 0.0.3（commit `8582e66`）的 40+ 条缺陷审查清单 | 2026-12-26 归档；大量条目的目标文件已在 0.1.0 删除或修复，状态保留原样 |
| [`OUTPUT-GATE.md`](OUTPUT-GATE.md) | 输出闸（`output_block`）机制、工件臂实验与判定器用法 | 测量数据来自 2026-12-09（agy 1.5.27）；其中判定器单测 `python -m unittest tests.test_output_gate` 目前仍可通过，端到端 runner 已失效 |
| [`BOUNDARIES.md`](BOUNDARIES.md) | 0.0.x 宿主 hook 契约、反汇编结论与已证伪路线 | 含部分历史实验数据 |

历史测试报告保留在 [`../reports/`](../reports/)（它们本身就是带日期的实验快照），历史抓包证据保留在 [`../evidence/`](../evidence/)。
