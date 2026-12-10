"""mitmproxy addon：抓取 Antigravity/Gemini API 请求体作为证据。

用途：验证 mojibake 注入是否真的进入了发往 Google 的请求体。
- 只记录 host 含 googleapis.com / antigravity / google.com 的请求
- 自动脱敏 Authorization / Cookie / API-key 等头
- 请求与响应各写一个 JSON 到 ~/.mitmproxy/captures/

用法：
  mitmdump --mode upstream:http://127.0.0.1:7897 --listen-port 8899 -s scripts/mitm_capture_addon.py
然后客户端设置 HTTPS_PROXY=http://127.0.0.1:8899。
"""
import json
import os

CAP = os.environ.get(
    "HELM_MITM_CAP",
    os.path.join(os.path.expanduser("~"), ".mitmproxy", "captures"),
)
os.makedirs(CAP, exist_ok=True)
MAX_BODY = 400_000
SECRET_HEADERS = {"authorization", "cookie", "x-goog-api-key", "proxy-authorization"}


def _safe_headers(headers):
    return {k: ("<REDACTED>" if k.lower() in SECRET_HEADERS else v) for k, v in headers.items()}


def _write(prefix, flow, extra):
    try:
        body = flow.request.get_text(strict=False) if prefix == "req" else flow.response.get_text(strict=False)
    except Exception:
        body = ""
    body = body or ""
    if len(body) > MAX_BODY:
        body = body[:MAX_BODY] + f"...<truncated {len(body) - MAX_BODY}B>"
    rec = {
        "id": flow.id,
        "host": flow.request.pretty_host,
        "method": flow.request.method,
        "path": flow.request.path,
        "http_version": flow.request.http_version,
        **extra,
        "body_len": len(body),
        "body": body,
    }
    with open(os.path.join(CAP, f"{prefix}-{flow.id}.json"), "w", encoding="utf-8") as f:
        json.dump(rec, f, ensure_ascii=False, indent=2)


def request(flow):
    host = flow.request.pretty_host
    if not any(x in host for x in ("googleapis.com", "antigravity", "google.com")):
        return
    _write("req", flow, {"headers": _safe_headers(flow.request.headers)})


def response(flow):
    host = flow.request.pretty_host
    if not any(x in host for x in ("googleapis.com", "antigravity", "google.com")):
        return
    _write("resp", flow, {"status": flow.response.status_code if flow.response else None})
