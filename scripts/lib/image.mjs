// 图片渲染：Windows PowerShell + System.Drawing，零第三方依赖。
// 安全要求：路径全部经环境变量传入（禁止字符串拼接进 -Command），
// 并在 finally 里立即删除临时 .txt（及用于 base64 的临时 .png），不遗留任务原文。
import { execFile } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const RENDER_PS = [
  '$ErrorActionPreference = "Stop"',
  'Add-Type -AssemblyName System.Drawing',
  '$t = [System.IO.File]::ReadAllText($env:HELM_TXT_PATH, [System.Text.Encoding]::UTF8)',
  '$lines = $t -split "`r?`n"',
  'if ($lines.Count -eq 0) { $lines = @(" ") }',
  '$font = New-Object System.Drawing.Font("Microsoft YaHei", 22)',
  '$pad = 40; $lh = 34',
  '$probe = New-Object System.Drawing.Bitmap(1, 1)',
  '$pg = [System.Drawing.Graphics]::FromImage($probe)',
  '$max = 1',
  'foreach ($l in $lines) { $m = $pg.MeasureString($l, $font).Width; if ($m -gt $max) { $max = $m } }',
  '$pg.Dispose(); $probe.Dispose()',
  '$width = [int][Math]::Min(2400, [Math]::Max(600, $max + 2 * $pad))',
  '$height = [int][Math]::Max(120, $lines.Count * $lh + 2 * $pad)',
  '$bmp = New-Object System.Drawing.Bitmap($width, $height)',
  '$g = [System.Drawing.Graphics]::FromImage($bmp)',
  '$g.Clear([System.Drawing.Color]::FromArgb(24, 24, 27))',
  '$brush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(230, 230, 230))',
  '$y = $pad',
  'foreach ($l in $lines) { $g.DrawString($l, $font, $brush, $pad, $y); $y += $lh }',
  '$bmp.Save($env:HELM_PNG_PATH, [System.Drawing.Imaging.ImageFormat]::Png)',
  'if ($env:HELM_TO_CLIPBOARD -eq "1") {',
  '  Add-Type -AssemblyName System.Windows.Forms',
  '  [System.Windows.Forms.Clipboard]::SetImage($bmp)',
  '}',
  '$brush.Dispose(); $font.Dispose(); $g.Dispose(); $bmp.Dispose()',
].join('; ');

function runPowerShell(script, env, { sta = false, timeout = 30000 } = {}) {
  const args = ['-NoProfile', '-NonInteractive'];
  if (sta) args.push('-STA');
  args.push('-Command', script);
  return new Promise((resolve) => {
    execFile('powershell', args, { timeout, windowsHide: true, env: { ...process.env, ...env } }, (err, stdout, stderr) => {
      resolve({ ok: !err, stdout: String(stdout || ''), stderr: String(stderr || (err && err.message) || '') });
    });
  });
}

export async function renderTextToPngBase64(text, { toClipboard = false } = {}) {
  if (process.platform !== 'win32') {
    throw new Error('图片方式目前只支持 Windows；请改用短 ID 或草稿文件。');
  }
  const body = String(text ?? '').trim();
  if (!body) throw new Error('先写点什么。');

  const dir = join(tmpdir(), 'helm-a-img');
  mkdirSync(dir, { recursive: true });
  const stem = `${Date.now()}-${randomBytes(6).toString('hex')}`;
  const txtPath = join(dir, `${stem}.txt`);
  const pngPath = join(dir, `${stem}.png`);

  writeFileSync(txtPath, body, { encoding: 'utf8', mode: 0o600 });
  try {
    const res = await runPowerShell(
      RENDER_PS,
      {
        HELM_TXT_PATH: txtPath,
        HELM_PNG_PATH: pngPath,
        HELM_TO_CLIPBOARD: toClipboard ? '1' : '0',
      },
      { sta: toClipboard },
    );
    if (!res.ok || !existsSync(pngPath)) {
      throw new Error(`渲染图片失败：${(res.stderr || res.stdout).trim().slice(0, 300)}`);
    }
    return readFileSync(pngPath).toString('base64');
  } finally {
    rmSync(txtPath, { force: true });
    rmSync(pngPath, { force: true });
  }
}

export async function readWindowsClipboardText() {
  if (process.platform !== 'win32') throw new Error('剪贴板读取目前仅支持 Windows');
  const script = '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-Clipboard -Raw';
  const res = await runPowerShell(script, {}, { sta: true });
  if (!res.ok) throw new Error(`读取剪贴板失败：${res.stderr.trim().slice(0, 200)}`);
  return res.stdout;
}

export async function writeWindowsClipboardText(text) {
  if (process.platform !== 'win32') throw new Error('剪贴板写入目前仅支持 Windows');
  const dir = join(tmpdir(), 'helm-a-img');
  mkdirSync(dir, { recursive: true });
  const txtPath = join(dir, `clip-${Date.now()}-${randomBytes(4).toString('hex')}.txt`);
  writeFileSync(txtPath, String(text ?? ''), { encoding: 'utf8', mode: 0o600 });
  try {
    const script = '$t = [System.IO.File]::ReadAllText($env:HELM_TXT_PATH, [System.Text.Encoding]::UTF8); Set-Clipboard -Value $t';
    const res = await runPowerShell(script, { HELM_TXT_PATH: txtPath }, { sta: true });
    if (!res.ok) throw new Error(`写入剪贴板失败：${res.stderr.trim().slice(0, 200)}`);
  } finally {
    rmSync(txtPath, { force: true });
  }
}
