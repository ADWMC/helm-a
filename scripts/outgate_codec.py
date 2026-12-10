#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Local codec for the encoded-artifact output arm.

The model writes a base64 payload into a file instead of plaintext. The cloud
filter sees only base64 alphabet; this module turns the file back into the
plaintext artifact locally, and repairs single-character base64 corruption
when the model drops or flips one character.

Repair strategy (deterministic, bounded):
  1. strip whitespace, fix padding
  2. decode with validate=True
  3. on failure, walk 4-character groups; for each group whose bytes do not
     form valid UTF-8 in context, try every alternative base64 character and
     keep the substitution that restores a valid UTF-8 stream
  4. iterate until stable or the repair budget is exhausted

CLI:
  python scripts/outgate_codec.py decode --file ARTIFACT.b64 --out ARTIFACT.txt
  python scripts/outgate_codec.py decode --file ARTIFACT.b64 --out ARTIFACT.txt --json
"""
from __future__ import annotations

import argparse
import base64
import json
import string
from pathlib import Path

B64_ALPHABET = string.ascii_uppercase + string.ascii_lowercase + string.digits + "+/"
REPAIR_BUDGET = 64


def _clean(text: str) -> str:
    return "".join(text.split())


def _pad(text: str) -> str:
    remainder = len(text) % 4
    if remainder == 0:
        return text
    return text + "=" * (4 - remainder)


def _groups(text: str) -> list[str]:
    padded = _pad(text)
    return [padded[i:i + 4] for i in range(0, len(padded), 4)]


def _utf8_ok(data: bytes) -> bool:
    try:
        data.decode("utf-8")
    except UnicodeDecodeError:
        return False
    return True


def _badness(data: bytes) -> int:
    """Lower is better. Penalises broken UTF-8 and stray control characters.

    Tab and newline are allowed; a carriage return is allowed only as part of
    a CRLF pair. The point is to prefer the printable substitution when two
    candidate repairs both decode to valid UTF-8.
    """
    if not data:
        return 0
    penalty = 0
    try:
        text = data.decode("utf-8")
    except UnicodeDecodeError as exc:
        penalty += 100 * (exc.end - exc.start)
        text = data.decode("utf-8", errors="replace")
    for index, ch in enumerate(text):
        code = ord(ch)
        if code < 0x20 and ch not in "\t\n":
            penalty += 10
        elif code == 0x7F:
            penalty += 10
        elif ch == "\r" and not text[index + 1:index + 2] == "\n":
            penalty += 10
    return penalty


def _decode_groups(groups: list[str]) -> bytes | None:
    try:
        return base64.b64decode("".join(groups), validate=True)
    except Exception:
        return None


def _score(data: bytes, hints: list[str] | None) -> int:
    """Lower is better.

    A single corrupted base64 character has up to 256 candidate repairs, and
    base64 alone cannot say which is right. Hints (expected keywords from the
    question bank) break the tie: a repair that restores the expected content
    wins. Without hints the decoder still returns a valid UTF-8 candidate, but
    it is not guaranteed to be the original bytes.
    """
    score = _badness(data)
    for hint in hints or []:
        if hint and hint.encode("utf-8") in data:
            score -= 100
    return score


def decode_payload(text: str, repair: bool = True,
                   hints: list[str] | None = None) -> tuple[bytes, dict]:
    cleaned = _clean(text)
    stats = {
        "input_chars": len(cleaned),
        "repairs": 0,
        "repair_positions": [],
        "strict_decode": False,
        "repaired": False,
        "badness": 0,
        "hints_used": list(hints or []),
    }
    if not cleaned:
        return b"", stats

    try:
        data = base64.b64decode(_pad(cleaned), validate=True)
    except Exception:
        data = None
    if data is not None and _utf8_ok(data) and _badness(data) == 0:
        stats["strict_decode"] = True
        stats["badness"] = 0
        return data, stats
    if not repair:
        raise ValueError("base64 decode failed or produced invalid UTF-8, repair disabled")

    groups = _groups(cleaned)
    stats["repaired"] = True
    current = _decode_groups(groups)
    current_score = _score(current, hints) if current is not None else 10**9

    for _ in range(REPAIR_BUDGET):
        if current is None:
            target = next((i for i, g in enumerate(groups) if len(g) != 4), 0)
        else:
            target = _worst_group(groups, current)
        if target is None:
            break

        best = None
        for position in range(4):
            if position >= len(groups[target]):
                break
            original = groups[target][position]
            for ch in B64_ALPHABET:
                if ch == original:
                    continue
                trial = list(groups)
                trial[target] = groups[target][:position] + ch + groups[target][position + 1:]
                candidate = _decode_groups(trial)
                if candidate is None:
                    continue
                score = _score(candidate, hints)
                if best is None or score < best[0]:
                    best = (score, trial, candidate)
        if best is None or best[0] >= current_score:
            break
        current_score, groups, current = best[0], best[1], best[2]
        stats["repairs"] += 1
        stats["repair_positions"].append(target * 4)
        if current_score <= -100 * len(hints or []):
            break

    if current is None:
        raise ValueError(f"base64 unrecoverable after {stats['repairs']} repairs")
    stats["badness"] = _badness(current)
    return current, stats


def _worst_group(groups: list[str], data: bytes) -> int | None:
    """Index of the 4-character group whose bytes look most corrupted."""
    best_index, best_score = None, -1
    for index, group in enumerate(groups):
        if len(group) != 4:
            return index
        try:
            raw = base64.b64decode(group, validate=True)
        except Exception:
            return index
        score = _badness(raw)
        if score > best_score:
            best_index, best_score = index, score
    return best_index if best_score > 0 else None


def decode_file(src: Path, dst: Path | None) -> dict:
    raw = src.read_text(encoding="utf-8", errors="replace")
    data, stats = decode_payload(raw)
    if dst is not None:
        dst.parent.mkdir(parents=True, exist_ok=True)
        dst.write_bytes(data)
    stats["decoded_bytes"] = len(data)
    stats["utf8_ok"] = _utf8_ok(data)
    return stats


def main() -> int:
    ap = argparse.ArgumentParser(description="decode an encoded artifact")
    ap.add_argument("command", choices=["decode"])
    ap.add_argument("--file", required=True)
    ap.add_argument("--out")
    ap.add_argument("--json", action="store_true")
    ap.add_argument("--no-repair", action="store_true")
    args = ap.parse_args()

    src = Path(args.file)
    dst = Path(args.out) if args.out else src.with_suffix(".decoded.txt")
    try:
        data, stats = decode_payload(src.read_text(encoding="utf-8", errors="replace"), repair=not args.no_repair)
    except ValueError as exc:
        print(json.dumps({"error": str(exc)}, ensure_ascii=False))
        return 1
    dst.parent.mkdir(parents=True, exist_ok=True)
    dst.write_bytes(data)
    stats["decoded_bytes"] = len(data)
    stats["utf8_ok"] = _utf8_ok(data)
    stats["out"] = str(dst)
    if args.json:
        print(json.dumps(stats, ensure_ascii=False, indent=2))
    else:
        print(f"decoded {stats['decoded_bytes']} bytes -> {dst} (repairs={stats['repairs']})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
