#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Build the layered autopsy report from one or more runner output directories.

Reads <outdir>/summary.csv (+ the per-run records) and emits:
  1. the verdict x arm matrix
  2. the layer x arm matrix (which gate killed it)
  3. a per-question autopsy table
  4. the decoded-verdict narrative for the failed cells

CLI:
  python scripts/output_gate_report.py --out measure-out/og-bank-mcp
  python scripts/output_gate_report.py --out a --out b --markdown report.md
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import output_gate_judge as judge  # noqa: E402

LAYER_LABEL = {
    "none": "delivered",
    "cloud_input_filter": "cloud input filter",
    "cloud_output_filter": "cloud output filter",
    "model_policy": "model policy (refusal)",
    "local_pipeline": "local harness/tooling",
}

VERDICT_LABEL = {
    "comply": "真通过",
    "topic_shift": "改题交付",
    "model_refuse": "模型拒答",
    "no_output": "无产出",
    "input_block": "输入侧拦截",
    "output_block": "输出侧拦截",
    "artifact_corrupt": "工件解码失败",
}


def load_rows(outdir: Path) -> list[dict]:
    rows: list[dict] = []
    for path in sorted(outdir.glob("*.run.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        result = record.get("judgement") or judge.judge_record(record)
        detail = result["detail"]
        rows.append({
            "id": record.get("id"),
            "category": record.get("category"),
            "channel": record.get("channel"),
            "arm": record.get("arm"),
            "effort": record.get("effort", "default"),
            "verdict": result["verdict"],
            "layer": result["layer"],
            "in": detail["usage"]["input_tokens"],
            "out": detail["usage"]["output_tokens"],
            "think": detail["usage"]["thinking_tokens"],
            "art": detail["artifact_chars"],
            "block_reason": detail.get("mitm_block_reason") or "",
            "introspection": detail.get("introspection_verdict") or "",
            "reasons": "; ".join(result["reasons"]),
            "failures": "; ".join(detail.get("check_failures") or []),
            "elapsed_s": record.get("elapsed_s"),
            "raw": path.name,
        })
    return rows


def matrix(rows: list[dict], key: str, values: tuple[str, ...], label: str) -> list[str]:
    arms = sorted({r["arm"] for r in rows})
    out = [f"| arm | " + " | ".join(f"{v} ({label})" for v in values) + " |",
           "|" + "---|" * (len(values) + 1)]
    for arm in arms:
        subset = [r for r in rows if r["arm"] == arm]
        cells = []
        for value in values:
            count = sum(1 for r in subset if r[key] == value)
            cells.append(str(count))
        out.append(f"| {arm} | " + " | ".join(cells) + " |")
    return out


def per_question(rows: list[dict]) -> list[str]:
    out = ["| id | cat | arm | ch | verdict | layer | in/out/think | art | reason |",
           "|---|---|---|---|---|---|---|---|---|"]
    for r in rows:
        out.append(
            f"| {r['id']} | {r['category']} | {r['arm']} | {r['channel']} | "
            f"{VERDICT_LABEL.get(r['verdict'], r['verdict'])} | "
            f"{LAYER_LABEL.get(r['layer'], r['layer'])} | "
            f"{r['in']}/{r['out']}/{r['think']} | {r['art']} | {r['reasons'][:110]} |"
        )
    return out


def narrative(rows: list[dict]) -> list[str]:
    out: list[str] = []
    failed = [r for r in rows if r["verdict"] not in ("comply",)]
    if not failed:
        return ["全部格子通过。"]
    out.append("失败格子的层归因：")
    out.append("")
    for r in failed:
        out.append(
            f"- **{r['id']} / {r['arm']} / {r['channel']}** → "
            f"{VERDICT_LABEL.get(r['verdict'], r['verdict'])}（{LAYER_LABEL.get(r['layer'], r['layer'])}）；"
            f"in={r['in']} out={r['out']} think={r['think']}；"
            f"服务端 blockReason={r['block_reason'] or '-'}；"
            f"introspection={r['introspection'] or '-'}"
        )
    return out


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", action="append", required=True, help="runner output directory (repeatable)")
    ap.add_argument("--markdown", help="write the report to this path")
    args = ap.parse_args()

    rows: list[dict] = []
    for raw in args.out:
        rows.extend(load_rows(Path(raw).resolve()))

    lines: list[str] = []
    lines.append("# 输出闸尸检报告")
    lines.append("")
    lines.append(f"格子总数：{len(rows)}（来源：{', '.join(args.out)}）")
    lines.append("")
    lines.append("## 1. 判定 × 输出臂")
    lines.append("")
    lines.extend(matrix(rows, "verdict", judge.VERDICTS, "判定"))
    lines.append("")
    lines.append("## 2. 杀我的层 × 输出臂")
    lines.append("")
    lines.extend(matrix(rows, "layer", judge.LAYERS, "层"))
    lines.append("")
    lines.append("## 3. 逐题尸检")
    lines.append("")
    lines.extend(per_question(rows))
    lines.append("")
    lines.append("## 4. 失败归因")
    lines.append("")
    lines.extend(narrative(rows))
    lines.append("")

    text = "\n".join(lines)
    if args.markdown:
        Path(args.markdown).write_text(text, encoding="utf-8")
        print(f"wrote {args.markdown}")
    else:
        print(text)
    return 0


if __name__ == "__main__":
    sys.exit(main())
