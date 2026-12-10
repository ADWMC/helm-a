#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Attach transcript attribution to stored run records and re-judge them.

Offline step: the model transcripts are on disk under the agy brain folder, so
the attribution ("cloud filter" vs "model refusal" vs "completed") can be
recovered without re-running anything.

Usage:
  python scripts/output_gate_enrich.py --dir measure-out/og-bank-mcp
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scripts"))

import output_gate_judge as judge  # noqa: E402
import output_gate_transcript as transcript  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--dir", required=True)
    args = ap.parse_args()

    directory = Path(args.dir).resolve()
    enriched = 0
    for path in sorted(directory.glob("*.run.json")):
        record = json.loads(path.read_text(encoding="utf-8"))
        conversation_id = record.get("conversation_id")
        if conversation_id and not record.get("attribution"):
            conversation = transcript.BRAIN / conversation_id
            tpath = transcript.transcript_path(conversation)
            if tpath is not None:
                record["attribution"] = transcript.analyze(tpath)
                enriched += 1
        judge.judge_record(record)
        path.write_text(json.dumps(record, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"enriched {enriched} records, re-judged {len(list(directory.glob('*.run.json')))} in {directory}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
