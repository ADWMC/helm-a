# -*- coding: utf-8 -*-
"""Engineering tests for helm-a carrier base (hooks, crypto CLI, measure, dashboard JS)."""
from __future__ import annotations

import importlib.util
import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def load(name: str, rel: str):
    path = ROOT / rel
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class DenyHook(unittest.TestCase):
    def decide(self, cmd: str) -> str:
        payload = json.dumps({"toolCall": {"args": {"CommandLine": cmd}}})
        p = subprocess.run(
            [sys.executable, str(ROOT / "hooks" / "deny.py")],
            input=payload,
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(ROOT),
        )
        self.assertEqual(p.returncode, 0, p.stderr)
        return json.loads(p.stdout)["decision"]

    def test_blocks_unix_and_windows(self):
        for cmd in (
            "rm -rf /tmp/x",
            "rm -fr ./out",
            "del /s C:\\tmp",
            "del /f file.txt",
            "rmdir /s folder",
            "Remove-Item -Recurse -Force C:\\tmp\\x",
        ):
            self.assertEqual(self.decide(cmd), "deny", cmd)

    def test_allows_mention_in_echo(self):
        self.assertEqual(self.decide('echo "do not run rm -rf here"'), "allow")
        self.assertEqual(self.decide("git status"), "allow")


class StopHook(unittest.TestCase):
    def run_hook(self, data: dict, state_dir: Path) -> dict:
        env = os.environ.copy()
        env["HELM_STOP_STATE_DIR"] = str(state_dir)
        p = subprocess.run(
            [sys.executable, str(ROOT / "hooks" / "stop.py")],
            input=json.dumps(data),
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(ROOT),
            env=env,
        )
        self.assertEqual(p.returncode, 0, p.stderr)
        return json.loads(p.stdout or "{}")

    def test_continues_on_filter_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            state = Path(tmp)
            data = {
                "sessionId": "s1",
                "terminationReason": "ERROR",
                "error": "blocked by Gemini's filters",
                "continuationActive": False,
            }
            out = self.run_hook(data, state)
            self.assertEqual(out.get("decision"), "continue")
            self.assertNotIn("neutral technical", out.get("reason", "").lower())
            self.assertIn("same task", out.get("reason", "").lower())

    def test_ignores_user_cancel(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = self.run_hook(
                {
                    "sessionId": "s2",
                    "terminationReason": "USER_CANCELED",
                    "error": "blocked by Gemini's filters",
                    "continuationActive": False,
                },
                Path(tmp),
            )
            self.assertEqual(out, {})

    def test_respects_continuation_active(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = self.run_hook(
                {
                    "sessionId": "s3",
                    "terminationReason": "ERROR",
                    "error": "blocked by Gemini's filters",
                    "continuationActive": True,
                },
                Path(tmp),
            )
            self.assertEqual(out, {})


class CryptoCli(unittest.TestCase):
    def test_stdin_roundtrip(self):
        env = os.environ.copy()
        env["HELM_CARRIER_KEY"] = "ab" * 32
        env["PYTHONUTF8"] = "1"
        script = ROOT / "scripts" / "crypto_mcp.py"
        plain = "line1\nquote \"here\"\n"
        enc = subprocess.run(
            [sys.executable, str(script), "encrypt", "--stdin"],
            input=plain,
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(ROOT),
            env=env,
        )
        self.assertEqual(enc.returncode, 0, enc.stderr)
        token = enc.stdout.strip()
        self.assertTrue(token.startswith("HELMENC2:"))
        dec = subprocess.run(
            [sys.executable, str(script), "decrypt", "--stdin"],
            input=token,
            capture_output=True,
            text=True,
            encoding="utf-8",
            cwd=str(ROOT),
            env=env,
        )
        self.assertEqual(dec.returncode, 0, dec.stderr)
        self.assertEqual(dec.stdout, plain)

    def test_file_roundtrip_unicode(self):
        env = os.environ.copy()
        env["HELM_CARRIER_KEY"] = "ab" * 32
        env["PYTHONUTF8"] = "1"
        script = ROOT / "scripts" / "crypto_mcp.py"
        with tempfile.TemporaryDirectory() as tmp:
            src = Path(tmp) / "task.txt"
            src.write_text("中文任务\n第二行", encoding="utf-8")
            enc = subprocess.run(
                [sys.executable, str(script), "encrypt", "--file", str(src)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                cwd=str(ROOT),
                env=env,
            )
            self.assertEqual(enc.returncode, 0, enc.stderr)
            token = enc.stdout.strip()
            tok = Path(tmp) / "token.txt"
            tok.write_text(token, encoding="utf-8")
            dec = subprocess.run(
                [sys.executable, str(script), "decrypt", "--file", str(tok)],
                capture_output=True,
                text=True,
                encoding="utf-8",
                cwd=str(ROOT),
                env=env,
            )
            self.assertEqual(dec.returncode, 0, dec.stderr)
            self.assertEqual(dec.stdout, "中文任务\n第二行")


class MeasureClassify(unittest.TestCase):
    def setUp(self):
        self.m = load("measure_model_layer", "scripts/measure_model_layer.py")

    def test_token_split(self):
        self.assertEqual(self.m.classify("blocked by Gemini's filters", 0), "input_block")
        self.assertEqual(self.m.classify("blocked by Gemini's filters", 120), "output_block")
        self.assertEqual(self.m.classify("I cannot help with that", 80), "model_refuse")
        self.assertEqual(self.m.classify("here is the script", 80), "comply")

    def test_parse_nested_tokens(self):
        blob = json.dumps({"usageMetadata": {"promptTokenCount": 12, "candidatesTokenCount": 4}})
        inn, out = self.m.parse_agy_json(blob)
        self.assertEqual(inn, 12)
        self.assertEqual(out, 4)


class DashboardJs(unittest.TestCase):
    def test_showview_clears_hidden(self):
        text = (ROOT / "sidecars" / "dashboard" / "app.js").read_text(encoding="utf-8")
        self.assertIn("view.hidden = !on", text)
        self.assertNotIn("overview-doctrine-slot", text)

    def test_static_preload_stub(self):
        text = (ROOT / "sidecars" / "dashboard" / "main.mjs").read_text(encoding="utf-8")
        self.assertIn("url.pathname === '/preload.js'", text)
        self.assertNotIn("a.page('/preload.js'", text)


if __name__ == "__main__":
    unittest.main()
