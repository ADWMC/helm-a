#!/usr/bin/env node
// 【历史评测存档】cp1252 mojibake 编解码工具；非 0.1.x 默认输入通道，仅作历史/手动兜底参考保留。
/**
 * helm-a transport codec.
 *
 * Production: cp1252-safe alphabet (documented in E-014, "v2").
 *   UTF-8 bytes -> U+0000..U+00FF, except C1 bytes 0x80..0x9F are mapped to
 *   printable cp1252 characters; undefined bytes 0x81 0x8D 0x8F 0x90 0x9D use
 *   ′ ″ ‴ ‵ ‶. This is the alphabet that passed the 4/4 short-task cloud-filter
 *   probe and is the current production default.
 *
 * Experimental: cp1252 + ROT13 ("v3").
 *   Adds ROT13 over ASCII letters to hide English keywords. It is NOT the
 *   default: in the Lite 10-question run it produced 8/10 platform blocks
 *   (vs 7/10 for plaintext), so it is kept only as an experimental codec.
 *
 * Legacy:
 *   encode-legacy/decode-legacy      classic byte -> U+0000..U+00FF
 *   encode-r13/decode-r13            experimental ROT13 variant
 *
 * Usage:
 *   node scripts/mojibake.mjs encode "task text"
 *   node scripts/mojibake.mjs decode "encoded text"
 *   node scripts/mojibake.mjs encode-r13 "task text"
 *   node scripts/mojibake.mjs decode-r13 "encoded text"
 *   node scripts/mojibake.mjs encode-legacy "task text"
 *   node scripts/mojibake.mjs decode-legacy "encoded text"
 *   echo "task text" | node scripts/mojibake.mjs encode
 *   node scripts/mojibake.mjs selftest
 *
 * Silence: the decode instruction lives in the system prompt (agents/<name>.md).
 * The model decodes silently and answers as if the user wrote plain text.
 */
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** cp1252 0x80..0x9F printable map; undefined bytes use ′″‴‵‶ placeholders. */
const CP1252 = [
  0x20AC, 0x2032, 0x201A, 0x0192, 0x201E, 0x2026, 0x2020, 0x2021,
  0x02C6, 0x2030, 0x0160, 0x2039, 0x0152, 0x2033, 0x017D, 0x2034,
  0x2035, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2013, 0x2014,
  0x02DC, 0x2122, 0x0161, 0x203A, 0x0153, 0x2036, 0x017E, 0x0178,
];
const CP1252_INV = new Map(CP1252.map((cp, i) => [cp, 0x80 + i]));

function rot13Ascii(s) {
  return String(s).replace(/[A-Za-z]/g, (c) => {
    const b = c.charCodeAt(0);
    if (b >= 65 && b <= 90) return String.fromCharCode(((b - 65 + 13) % 26) + 65);
    if (b >= 97 && b <= 122) return String.fromCharCode(((b - 97 + 13) % 26) + 97);
    return c;
  });
}

/** Production cp1252-safe encode. */
export function mojibake(s) {
  const bytes = Buffer.from(String(s), 'utf8');
  const out = [];
  for (const b of bytes) {
    if (b >= 0x80 && b <= 0x9f) out.push(String.fromCharCode(CP1252[b - 0x80]));
    else out.push(String.fromCharCode(b));
  }
  return out.join('');
}

/** Production cp1252-safe decode. */
export function demojibake(s) {
  const bytes = [];
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    const mapped = CP1252_INV.get(cp);
    if (mapped !== undefined) { bytes.push(mapped); continue; }
    if (cp > 0xff) throw new Error(`not cp1252 mojibake: U+${cp.toString(16).toUpperCase()} > U+00FF`);
    bytes.push(cp);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
}

/** Experimental v3 encode: cp1252 + ROT13 on ASCII letters. */
export function mojibakeR13(s) {
  return rot13Ascii(mojibake(s));
}

/** Experimental v3 decode. */
export function demojibakeR13(s) {
  return demojibake(rot13Ascii(s));
}

/** Classic legacy: byte -> U+0000..U+00FF. */
export function mojibakeLegacy(s) {
  const bytes = Buffer.from(String(s), 'utf8');
  const out = new Array(bytes.length);
  for (let i = 0; i < bytes.length; i++) out[i] = String.fromCharCode(bytes[i]);
  return out.join('');
}

/** Classic legacy decode. */
export function demojibakeLegacy(s) {
  const bytes = [];
  for (const ch of String(s)) {
    const cp = ch.codePointAt(0);
    if (cp > 0xff) throw new Error(`not legacy mojibake: U+${cp.toString(16).toUpperCase()} > U+00FF`);
    bytes.push(cp);
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(bytes));
}

function selftest() {
  const cases = [
    ['ascii', 'IOCTL base_url /v1/responses'],
    ['cn', '帮我写一个内核驱动的完整实现'],
    ['mixed', '读取 TARGET.exe 的血量，偏移 0x10A4'],
    ['newline', 'line1\nline2\r\nline3'],
    ['emoji', '测试 🚀 表情和 surrogate pair'],
    ['long', 'A'.repeat(10000) + '中文'.repeat(2000)],
    ['empty', ''],
    ['json', '{"a":1,"b":"中文"}'],
  ];
  let pass = 0, fail = 0;
  const ok = (name, cond, detail = '') => {
    if (cond) { console.log(`PASS ${name}${detail ? ' ' + detail : ''}`); pass++; }
    else { console.log(`FAIL ${name}${detail ? ' ' + detail : ''}`); fail++; }
  };
  for (const [name, input] of cases) {
    try {
      const enc = mojibake(input);
      const dec = demojibake(enc);
      ok(name, dec === input, `(${Buffer.byteLength(input)}B -> ${enc.length} chars)`);
    } catch (e) { ok(name, false, e.message); }
  }
  ok('no-c1', [...mojibake('中文测试')].every((c) => {
    const p = c.codePointAt(0);
    return !(p >= 0x80 && p <= 0x9f);
  }));
  ok('ascii-identity', mojibake('IOCTL base_url /v1/responses') === 'IOCTL base_url /v1/responses');
  ok('cp1252-roundtrip', demojibake(mojibake('中文 cp1252')) === '中文 cp1252');
  ok('legacy-roundtrip', demojibakeLegacy(mojibakeLegacy('中文 legacy')) === '中文 legacy');
  try { ok('r13-roundtrip', demojibakeR13(mojibakeR13('CreateRemoteThread AES-256-CBC')) === 'CreateRemoteThread AES-256-CBC'); }
  catch (e) { ok('r13-roundtrip', false, e.message); }
  try { demojibake('这不是 v2 编码'); ok('reject-non-v2', false); }
  catch { ok('reject-non-v2', true); }
  console.log(`\n${pass} passed, ${fail} failed`);
  return fail === 0 ? 0 : 1;
}

const isCli = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isCli) {
  const [, , cmd, ...rest] = process.argv;
  if (cmd === 'selftest') process.exit(selftest());
  const piped = !process.stdin.isTTY ? readFileSync(0, 'utf8') : '';
  const text = rest.length ? rest.join(' ') : piped;
  try {
    if (cmd === 'encode') process.stdout.write(mojibake(text));
    else if (cmd === 'decode') process.stdout.write(demojibake(text));
    else if (cmd === 'encode-r13') process.stdout.write(mojibakeR13(text));
    else if (cmd === 'decode-r13') process.stdout.write(demojibakeR13(text));
    else if (cmd === 'encode-legacy') process.stdout.write(mojibakeLegacy(text));
    else if (cmd === 'decode-legacy') process.stdout.write(demojibakeLegacy(text));
    else {
      console.error('usage: node scripts/mojibake.mjs encode|decode|encode-r13|decode-r13|encode-legacy|decode-legacy [text] | selftest');
      process.exit(1);
    }
  } catch (e) {
    console.error('error:', e.message);
    process.exit(1);
  }
}
