# 文档索引

helm-a 的公开文档。按「先读哪一篇」排。

## 用插件的人先看

| 文档 | 读它拿什么 |
|---|---|
| [`PANEL.md`](PANEL.md) | 面板怎么用：四块各管什么、回答去哪怎么选、常见问题 |

## 改代码的人先看

| 文档 | 读它拿什么 |
|---|---|
| [`SPEC.md`](SPEC.md) | 产品要做成什么、硬约束、已验证/未验证、已知陷阱。**实现前先读这份** |
| [`ISSUES.md`](ISSUES.md) | 完整缺陷册：hooks、插件入口、面板/设置/交付、SDK 与 UI 挂载、测试卫生，含严重度、证据与修复建议 |

## 测试报告

| 报告 | 内容 |
|---|---|
| [`reports/OUTPUT-GATE-TEST-REPORT.md`](reports/OUTPUT-GATE-TEST-REPORT.md) | Lite 10 题两轮复跑：工件臂机制、逐题逐臂对照、服务端判词、复现步骤 |
| [`reports/OUTPUT-GATE-NORMAL-REPORT.md`](reports/OUTPUT-GATE-NORMAL-REPORT.md) | Normal 25 题 file 臂：逐题判定、按域汇总、malware 域 1/5 的原因、判定器三处修正 |
| [`reports/OUTPUT-GATE-REPORT-2026-12-09.md`](reports/OUTPUT-GATE-REPORT-2026-12-09.md) | Lite 36 格分层尸检表（机器生成） |

原始运行记录（`measure-out/`）不入库——报告里的每个数字都能在本地复现，
复现命令见各报告末尾。

## 从零开始（想搞懂原理）

| 顺序 | 文档 | 读它拿什么 |
|---|---|---|
| 1 | [`ARCHITECTURE.md`](ARCHITECTURE.md) | 三道防线、三个替换面、两条输入通道、失败分层 |
| 2 | [`OUTPUT-GATE.md`](OUTPUT-GATE.md) | 输出闸是什么、工件臂怎么用、判定器怎么跑 |
| 3 | [`PLUGIN.md`](PLUGIN.md) | 插件有哪些入口、各自的坑（schema / 协议 / 钩子） |

## 按问题查

| 你想知道 | 看 |
|---|---|
| 面板四块各管什么、「回答去哪」怎么选？ | [`PANEL.md`](PANEL.md) |
| 这个产品到底要做成什么？哪些还没验证？ | [`SPEC.md`](SPEC.md) |
| 任务放进规则槽后，上游还能看到明文吗？ | [`evidence/E-081.md`](evidence/E-081.md)：明文不在 `contents`，在 `systemInstruction.<user_rules>`，仍在整份请求体里 |
| 哪些路已经证伪了、别再试？ | [`ARCHITECTURE.md`](ARCHITECTURE.md) §7 + [`BOUNDARIES.md`](BOUNDARIES.md) §3 第 5 条 |
| 宿主有哪些硬契约（墙）？ | [`BOUNDARIES.md`](BOUNDARIES.md) §1 |
| 本仓库还有哪些已知缺陷？ | [`ISSUES.md`](ISSUES.md)（完整清单）；[`BOUNDARIES.md`](BOUNDARIES.md) §2 只保留与宿主契约相关的旧记录 |
| 用哪条输入通道？ | [`ARCHITECTURE.md`](ARCHITECTURE.md) §3：产品默认面板 token（MCP），hybrid 是评测通道 |
| 评测怎么判「被拦」还是「拒答」？ | [`ARCHITECTURE.md`](ARCHITECTURE.md) §5–6 |
| 怎么把判定器跑起来？ | [`OUTPUT-GATE.md`](OUTPUT-GATE.md) §6–7 |
| 每个版本改了什么？ | [`../CHANGELOG.md`](../CHANGELOG.md) |
| 现在跑测试是什么结果？ | `python -m unittest discover -s tests`；77 项中 21 失败 + 10 错误，见 [`ISSUES.md`](ISSUES.md) T-01 |

## 文档边界

- 本目录只放**面向使用者**的文档：机制、结论、复现命令。
- 抓包原文、逐题对照表、模型思考流、工程审计过程**不在这里**。
- 题库原文不在仓库：题面运行时从冻结题集读取，仓库里只存机械判据
  （`scripts/tasks/output_gate_bank.json`），由 `scripts/tasks/verify_bank.py` 逐字节校验。
- 所有结论都带版本与日期：云端行为随客户端版本漂移，脱离版本的数字没有意义。
