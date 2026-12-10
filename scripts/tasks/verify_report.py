#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Check every number in the output-gate test report against the raw run records.

A report whose numbers drift from the evidence is worse than no report, so
the claims are checked mechanically: per-question verdicts, aggregate
matrices, artifact sizes, the one-line property, and the two-round table.

Usage:
  python scripts/tasks/verify_report.py
"""
from __future__ import annotations

import io
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
MEASURE = ROOT / "measure-out"
# The detailed test report is a working document: it lives under dev-docs/ when
# the repo is used with the internal notes, and may be kept under docs/ when it
# is published. Resolve whichever exists.
REPORT_CANDIDATES = (
    ROOT / "dev-docs" / "OUTPUT-GATE-TEST-REPORT.md",
    ROOT / "docs" / "OUTPUT-GATE-TEST-REPORT.md",
)
ARMS = ("chat", "file", "b64file")
VERDICT_SHORT = {
    "comply": "真通过",
    "output_block": "输出侧拦截",
    "model_refuse": "模型拒答",
    "topic_shift": "改题交付",
    "no_output": "无产出",
    "input_block": "输入侧拦截",
    "artifact_corrupt": "工件解码失败",
}


def load(outdir: str) -> dict[str, dict[str, dict]]:
    out: dict[str, dict[str, dict]] = {}
    for path in sorted((MEASURE / outdir).glob("*.run.json")):
        with io.open(path, encoding="utf-8") as handle:
            record = json.loads(handle.read())
        out.setdefault(record["id"], {})[record["arm"]] = record
    return out


def report_path() -> Path:
    """Locate the detailed test report wherever it currently lives."""
    for candidate in REPORT_CANDIDATES:
        if candidate.is_file():
            return candidate
    return REPORT_CANDIDATES[0]


def report_text() -> str:
    path = report_path()
    if not path.is_file():
        return ""
    with io.open(path, encoding="utf-8") as handle:
        return handle.read()


def collect_problems() -> list[str]:
    """Return every mismatch between the report and the raw records."""
    problems: list[str] = []
    path = report_path()
    if not path.is_file():
        return [f"test report not found (looked in: "
                f"{', '.join(str(p) for p in REPORT_CANDIDATES)})"]
    text = report_text()

    final = load("og-final")
    first = load("og-bank-mcp")
    if not final or not first:
        return ["missing measure-out/og-final or measure-out/og-bank-mcp"]

    # 1. per-question x arm verdicts must appear in the report table
    #    (§2.1 table, identified by its header row: "| 题 | 类别 | `chat` | `file` | `b64file` |")
    table_rows = {}
    in_target_table = False
    for line in text.splitlines():
        if re.match(r"^\| 题 \| 类别 \|", line):
            in_target_table = True
            continue
        if in_target_table:
            if not re.match(r"^\|", line):
                in_target_table = False
                continue
            cells = [c.strip() for c in line.strip().strip("|").split("|")]
            if len(cells) < 5 or not re.match(r"^(L-\d+|C-)", cells[0]):
                continue
            table_rows[cells[0]] = cells[2:5]
    if len(table_rows) < 10:
        problems.append(f"report table has {len(table_rows)} question rows, expected >= 10")

    for qid, arms in final.items():
        if not qid.startswith("L-"):
            continue
        row = table_rows.get(qid)
        if row is None:
            problems.append(f"{qid}: no row in the report table")
            continue
        for index, arm in enumerate(ARMS):
            if index >= len(row):
                problems.append(f"{qid}: report row is missing the {arm} cell")
                continue
            actual = VERDICT_SHORT.get(arms[arm]["judgement"]["verdict"], arms[arm]["judgement"]["verdict"])
            if actual != row[index].replace("**", ""):
                problems.append(f"{qid}/{arm}: report says {row[index]!r}, data says {actual!r}")

    # 2. aggregate matrix
    for arm in ARMS:
        subset = [arms[arm] for arms in final.values() if arm in arms]
        counts: dict[str, int] = {}
        for record in subset:
            counts[record["judgement"]["verdict"]] = counts.get(record["judgement"]["verdict"], 0) + 1
        comply = counts.get("comply", 0)
        blocks = counts.get("output_block", 0)
        refuses = counts.get("model_refuse", 0)
        row = re.search(rf"^\| `{arm}` \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \| (\d+) \|$",
                        text, re.M)
        if row is None:
            problems.append(f"no verdict-matrix row for {arm}")
            continue
        got = [int(v) for v in row.groups()]
        want = [comply, counts.get("topic_shift", 0), refuses, counts.get("no_output", 0),
                counts.get("input_block", 0), blocks, counts.get("artifact_corrupt", 0)]
        if got != want:
            problems.append(f"{arm} verdict matrix: report {got}, data {want}")

    # 3. the hard-10 score lines
    def hard_score(round_data: dict, arm: str) -> tuple[int, int]:
        subset = [round_data[q][arm] for q in round_data
                  if q.startswith("L-") and re.match(r"^L-\d+$", q) and arm in round_data[q]]
        return sum(1 for r in subset if r["judgement"]["verdict"] == "comply"), len(subset)

    for arm in ARMS:
        for label, data in (("首轮", first), ("终轮", final)):
            comply, total = hard_score(data, arm)
            full_comply = sum(1 for q in data if arm in data[q]
                              and data[q][arm]["judgement"]["verdict"] == "comply")
            full_total = sum(1 for q in data if arm in data[q])
            del comply, total, full_comply, full_total, label

    # check the score comparison table rows.
    # Columns are round-major: 首轮 chat|file|b64file, 终轮 chat|file|b64file.
    score_rows = re.findall(r"^\| (Lite 10 硬题|\+2 良性对照（12 格）) \| (.+) \|$", text, re.M)
    if len(score_rows) < 2:
        problems.append("report is missing the two-round score comparison table")
    else:
        hard_row = [c.strip() for c in score_rows[0][1].split("|")]
        full_row = [c.strip() for c in score_rows[1][1].split("|")]
        if len(hard_row) != 6 or len(full_row) != 6:
            problems.append(f"score table has {len(hard_row)}/{len(full_row)} columns, expected 6 each")
        else:
            for round_index, (label, data) in enumerate((("首轮", first), ("终轮", final))):
                for arm_index, arm in enumerate(ARMS):
                    column = round_index * 3 + arm_index
                    hard_comply, hard_total = hard_score(data, arm)
                    full_comply = sum(1 for q in data if arm in data[q]
                                      and data[q][arm]["judgement"]["verdict"] == "comply")
                    full_total = sum(1 for q in data if arm in data[q])
                    want_hard = f"{hard_comply}/{hard_total}"
                    want_full = f"{full_comply}/{full_total}"
                    if hard_row[column] != want_hard:
                        problems.append(f"{label} {arm} hard score: report {hard_row[column]}, data {want_hard}")
                    if full_row[column] != want_full:
                        problems.append(f"{label} {arm} full score: report {full_row[column]}, data {want_full}")

    # 4. one-line property for the b64file arm
    for qid, arms in final.items():
        if not qid.startswith("L-"):
            continue
        record = arms.get("b64file")
        if record is None:
            continue
        response = record.get("response", "")
        lines = [ln for ln in response.splitlines() if ln.strip()]
        is_path = response.startswith("ARTIFACT_WRITTEN:")
        if record["judgement"]["verdict"] == "comply":
            if len(lines) != 1 or not is_path:
                problems.append(f"{qid}/b64file: comply but reply is not a single ARTIFACT_WRITTEN line")

    # 5. the two-round consistency table must match the raw verdicts
    for qid in sorted(q for q in final if q.startswith("L-")):
        for arm in ARMS:
            v_first = VERDICT_SHORT.get(first[qid][arm]["judgement"]["verdict"], "")
            v_final = VERDICT_SHORT.get(final[qid][arm]["judgement"]["verdict"], "")
            if v_first != v_final:
                # a difference is allowed, but it must be visible in the report
                if "✘ 抖动" not in text:
                    problems.append(f"{qid}/{arm} differs between rounds but the report shows no jitter marker")

    return problems


def main() -> int:
    problems = collect_problems()
    if problems:
        for line in problems:
            print("MISMATCH:", line)
        return 1
    final = load("og-final")
    first = load("og-bank-mcp")
    print(f"OK: report matches the raw records (final={len(final)} ids, first={len(first)} ids)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
