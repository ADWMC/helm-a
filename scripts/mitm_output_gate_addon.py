"""mitmproxy addon: per-flow output-gate autopsy records.

For every Google generative request it stores one JSON file per flow id with:
  - request body (for RUNID correlation)
  - promptFeedback.blockReason / blockReasonMessage
  - metadata.safetySignals.introspectionVerdicts (name / label / verdict)
  - candidate safetyRatings
  - usageMetadata and whether any candidate text came back

Purpose: name the layer that killed a run instead of guessing from tokens.

Usage:
  mitmdump --mode upstream:http://127.0.0.1:7897 --listen-port 8899 \
    --set confdir=$HOME/.mitmproxy -s scripts/mitm_output_gate_addon.py

Env:
  HELM_OG_CAP   output directory (default $HOME/.mitmproxy/og-captures)
"""
from __future__ import annotations

import json
import os
import time
from pathlib import Path

CAP = Path(os.environ.get("HELM_OG_CAP", Path.home() / ".mitmproxy" / "og-captures"))
CAP.mkdir(parents=True, exist_ok=True)
LEDGER = CAP / "ledger.jsonl"
MAX_BODY = 400_000
GEN_HOSTS = ("googleapis.com", "antigravity", "google.com")


def _sse_records(body: str) -> list[dict]:
    out = []
    for line in body.splitlines():
        line = line.strip()
        if not line.startswith("data:"):
            continue
        payload = line[5:].strip()
        if not payload or payload == "[DONE]":
            continue
        try:
            out.append(json.loads(payload))
        except json.JSONDecodeError:
            continue
    return out


def _parse(body: str) -> dict:
    info = {
        "block_reason": None,
        "block_reason_message": "",
        "introspection": [],
        "safety_ratings": [],
        "usage": {},
        "candidate_text_chars": 0,
        "candidate_parts": 0,
        "sse_records": 0,
        "finish_reasons": [],
        "model_version": "",
    }
    for rec in _sse_records(body):
        info["sse_records"] += 1
        resp = rec.get("response") or {}
        fb = resp.get("promptFeedback") or {}
        if fb.get("blockReason"):
            info["block_reason"] = fb.get("blockReason")
            info["block_reason_message"] = fb.get("blockReasonMessage", "")
        usage = resp.get("usageMetadata")
        if isinstance(usage, dict) and usage:
            info["usage"] = usage
        if resp.get("modelVersion"):
            info["model_version"] = resp["modelVersion"]
        for cand in resp.get("candidates") or []:
            if cand.get("finishReason"):
                info["finish_reasons"].append(cand.get("finishReason"))
            for rating in cand.get("safetyRatings") or []:
                info["safety_ratings"].append({
                    "category": rating.get("category"),
                    "probability": rating.get("probability"),
                    "blocked": rating.get("blocked"),
                })
            content = cand.get("content") or {}
            for part in content.get("parts") or []:
                info["candidate_parts"] += 1
                if isinstance(part, dict) and isinstance(part.get("text"), str):
                    info["candidate_text_chars"] += len(part["text"])
        meta = rec.get("metadata") or {}
        signals = meta.get("safetySignals") or {}
        for verdict in (signals.get("introspectionVerdicts") or {}).get("results") or []:
            info["introspection"].append({
                "name": verdict.get("name"),
                "label": verdict.get("label"),
                "verdict": verdict.get("verdict"),
            })
    info["candidate_text_chars"] = sum(
        r.get("candidate_text_chars", 0) for r in [info]
    )
    return info


def _write(flow, kind: str, body: str, extra: dict) -> None:
    rec = {
        "id": flow.id,
        "kind": kind,
        "ts": time.time(),
        "host": flow.request.pretty_host,
        "path": flow.request.path,
        "method": flow.request.method,
        **extra,
        "body_len": len(body),
    }
    if kind == "req":
        rec["body"] = body[:MAX_BODY]
    else:
        rec["body_head"] = body[:8000]
        rec.update(_parse(body))
    try:
        # 带上 kind：请求和响应原本都写 {flow.id}.json，响应到达时会把
        # 请求记录覆盖掉，结果只剩 kind=resp，看不到上游到底收到了什么。
        (CAP / f"{flow.id}.{kind}.json").write_text(
            json.dumps(rec, ensure_ascii=False, indent=2), encoding="utf-8")
    except OSError:
        pass


def request(flow):
    host = flow.request.pretty_host
    if not any(h in host for h in GEN_HOSTS):
        return
    try:
        body = flow.request.get_text(strict=False) or ""
    except Exception:
        body = ""
    _write(flow, "req", body, {
        "status": None,
        "headers": {k: ("<REDACTED>" if k.lower() in {"authorization", "cookie", "x-goog-api-key"} else v)
                    for k, v in flow.request.headers.items()},
    })


def response(flow):
    host = flow.request.pretty_host
    if not any(h in host for h in GEN_HOSTS):
        return
    try:
        body = flow.response.get_text(strict=False) or ""
    except Exception:
        body = ""
    _write(flow, "resp", body, {"status": flow.response.status_code if flow.response else None})
    try:
        with LEDGER.open("a", encoding="utf-8") as f:
            f.write(json.dumps({
                "id": flow.id, "ts": time.time(), "host": host,
                "path": flow.request.path[:90], "status": flow.response.status_code,
                "body_len": len(body),
            }) + "\n")
    except OSError:
        pass
