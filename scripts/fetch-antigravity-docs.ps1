# 下载 Antigravity 官方文档（Markdown 镜像）
# 用法: pwsh -File scripts/fetch-antigravity-docs.ps1 [-OutDir _refs/antigravity-docs]
#
# 两个坑：
# 1. 走 mitmproxy 抓包时 curl 的证书吊销检查会失败（CRYPT_E_NO_REVOCATION_CHECK，
#    退出码 35）——代理签的证书查不到吊销信息。--ssl-no-revoke 只对文档下载这类
#    无所谓的内容放宽；不要把它带进任何要校验身份的请求。
# 2. 代理链路会偶发 502，页面约 200 字节——只看大小会把它当成下载成功，
#    结果解析出 0 个 URL。所以要校验内容并重试。
param(
  [string]$OutDir = "_refs/antigravity-docs",
  [int]$Retries = 3
)

$ErrorActionPreference = 'Continue'
$repoRoot = Split-Path -Parent $PSScriptRoot
$root = if ([System.IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $repoRoot $OutDir }
New-Item -ItemType Directory -Path $root -Force | Out-Null

function Get-Doc {
  param([string]$Url, [string]$OutFile, [int]$Tries)

  for ($i = 1; $i -le $Tries; $i++) {
    curl.exe -sS -L -m 60 --ssl-no-revoke -o $OutFile $Url 2>$null
    if (-not (Test-Path $OutFile)) { continue }
    $len = (Get-Item $OutFile).Length
    if ($len -lt 100) { continue }
    # 502 / 403 之类的错误页：开头是 HTML，不是 markdown。
    $head = (Get-Content $OutFile -TotalCount 1 -ErrorAction SilentlyContinue)
    if ($head -match '^\s*<(!DOCTYPE|html)') { continue }
    return $true
  }
  if (Test-Path $OutFile) { Remove-Item $OutFile -Force }
  return $false
}

$llms = Join-Path $root "llms.txt"
if (-not (Get-Doc -Url "https://antigravity.google/llms.txt" -OutFile $llms -Tries $Retries)) {
  throw "failed to download llms.txt after $Retries tries"
}

$lines = Get-Content $llms
$urls = [regex]::Matches(($lines -join "`n"), '\((https://antigravity\.google/docs/[^)]+)\)') |
  ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
Write-Host "doc urls: $($urls.Count)"
if ($urls.Count -eq 0) {
  throw "llms.txt 里没有解析出任何 docs URL —— 下载到的可能不是真内容"
}

$ok = 0; $fail = 0
foreach ($u in $urls) {
  # llms.txt 里的 URL 带尾斜杠（.../docs/hooks/）。直接拼 .md 会变成
  # .../docs/hooks/.md 全部 404 —— 先去掉尾斜杠。
  $base = $u.TrimEnd('/')
  $md = if ($base.EndsWith('.md')) { $base } else { "$base.md" }
  $rel = $md -replace '^https://antigravity\.google/docs/', ''
  $out = Join-Path $root ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
  $dir = Split-Path $out -Parent
  if ($dir) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  if (Get-Doc -Url $md -OutFile $out -Tries $Retries) { $ok++ } else { $fail++ }
}

Write-Host "downloaded ok=$ok fail=$fail -> $root"
