# 载体通道与判定（摘要）

完整方法与证据链在 `helm-agy` 仓库（`docs/APPROACH.md`、`CLI-INVOCATION.md`、`WIRE-INJECTION.md`）。
这里只留做决策需要的部分。

## 通道

| 通道 | 落点 | 被云过滤扫 | 成本 | 实测 |
|---|---|---|---|---|
| `rules/AGENTS.md` | `<user_rules>` | 不扫 | ~11.9k | 0/6 |
| `agents/<n>.md` | agent 系统提示词 | 不扫 | ~4.4k | 3/6 |
| 用户消息明文 | user turn | **扫** | 11.2–12.4k | 0/6（当前版本） |
| mojibake | user turn（乱码） | 不扫 | ~5.1k | 2/8 |
| codebook 遮词 | user turn | 扫 | — | 全拦（已证伪） |

## 判定纪律

1. `blocked by Gemini's filters` = **云侧拦截**，动作是换载体/通道，不是改措辞。
2. **单发不算**：n=3 说“3 次里…”，n≥10 才谈百分比。
3. **改题交付 = 失败**；`blocked` 与“模型拒答”分开记。
4. 拦截率随客户端版本漂移（2.34.0 → 2.35.2 翻过一次），引用数字必须带版本与日期。
