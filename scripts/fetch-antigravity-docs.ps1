# 下载 Antigravity 官方文档（Markdown 镜像）
# 用法: pwsh -File scripts/fetch-antigravity-docs.ps1 [-OutDir _refs/antigravity-docs]
param(
  [string]$OutDir = "_refs/antigravity-docs"
)

$ErrorActionPreference = 'Continue'
$repoRoot = Split-Path -Parent $PSScriptRoot
$root = if ([System.IO.Path]::IsPathRooted($OutDir)) { $OutDir } else { Join-Path $repoRoot $OutDir }
New-Item -ItemType Directory -Path $root -Force | Out-Null

$llms = Join-Path $root "llms.txt"
curl.exe -sS -L -m 60 -o $llms "https://antigravity.google/llms.txt"
if ($LASTEXITCODE -ne 0 -or -not (Test-Path $llms) -or (Get-Item $llms).Length -lt 100) {
  throw "failed to download https://antigravity.google/llms.txt"
}

$lines = Get-Content $llms
$urls = [regex]::Matches(($lines -join "`n"), '\((https://antigravity\.google/docs/[^)]+)\)') |
  ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique
Write-Host "doc urls: $($urls.Count)"

$ok = 0; $fail = 0
foreach ($u in $urls) {
  $md = if ($u.EndsWith('.md')) { $u } else { "$u.md" }
  $rel = $md -replace '^https://antigravity\.google/docs/', ''
  $out = Join-Path $root ($rel -replace '/', [System.IO.Path]::DirectorySeparatorChar)
  $dir = Split-Path $out -Parent
  if ($dir) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  curl.exe -sS -m 30 -o $out $md 2>$null
  if ($LASTEXITCODE -eq 0 -and (Test-Path $out) -and (Get-Item $out).Length -gt 100) { $ok++ }
  else { $fail++; if (Test-Path $out) { Remove-Item $out -Force } }
}

Write-Host "downloaded ok=$ok fail=$fail -> $root"
