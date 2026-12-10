<#
.SYNOPSIS
  Talk to the mihomo (Clash Verge) controller over its Windows named pipe.

.DESCRIPTION
  Clash Verge runs mihomo with -ext-ctl-pipe, so the REST API is served on a
  named pipe instead of a TCP port. This script issues the same endpoints
  over that pipe.

  The response is read as BYTES and dechunked before decoding: chunk sizes are
  byte counts, and the proxy list contains multi-byte characters (flag emoji),
  so a character-level reader computes the wrong offsets.

.EXAMPLE
  .\scripts\clash_ctl.ps1 -Command current
  .\scripts\clash_ctl.ps1 -Command nodes
  .\scripts\clash_ctl.ps1 -Command switch -Group 'GLOBAL' -Node '🇺🇸United States 01'
#>
param(
  [ValidateSet('version', 'proxies', 'current', 'nodes', 'switch', 'raw')]
  [string]$Command = 'current',
  [string]$Group = '',
  [string]$Node = '',
  [string]$Secret = 'set-your-secret'
)

$ErrorActionPreference = 'Stop'

$configPath = Join-Path $env:APPDATA 'io.github.clash-verge-rev.clash-verge-rev\config.yaml'
# The config stores the full path (\\.\pipe\name); NamedPipeClientStream wants
# the bare pipe name.
$pipeName = ((Get-Content $configPath | Where-Object { $_ -match '^\s*external-controller-pipe:' }) `
  -replace '^\s*external-controller-pipe:\s*', '' -replace '^"|"$', '').Trim() -replace '^\\\\\.\\pipe\\', ''

function Invoke-PipeRequest {
  param([string]$Method, [string]$Path, [object]$Body)

  $payload = if ($null -ne $Body) {
    [System.Text.Encoding]::UTF8.GetBytes((ConvertTo-Json $Body -Compress))
  } else { [byte[]]@() }

  $head = "$Method $Path HTTP/1.1`r`n" +
          "Host: localhost`r`n" +
          "Authorization: Bearer $Secret`r`n" +
          "Content-Type: application/json`r`n" +
          "Content-Length: $($payload.Length)`r`n" +
          "Connection: close`r`n`r`n"
  $headBytes = [System.Text.Encoding]::UTF8.GetBytes($head)

  $pipe = New-Object System.IO.Pipes.NamedPipeClientStream('.', $pipeName, [System.IO.Pipes.PipeDirection]::InOut)
  $pipe.Connect(5000)
  try {
    $pipe.Write($headBytes, 0, $headBytes.Length)
    if ($payload.Length -gt 0) { $pipe.Write($payload, 0, $payload.Length) }
    $pipe.Flush()

    # read raw bytes until the server closes
    $memory = New-Object System.IO.MemoryStream
    $buffer = New-Object byte[] 65536
    while (($read = $pipe.Read($buffer, 0, $buffer.Length)) -gt 0) {
      $memory.Write($buffer, 0, $read)
    }
    $rawBytes = $memory.ToArray()
    $memory.Dispose()
  } finally {
    $pipe.Dispose()
  }

  $text = [System.Text.Encoding]::UTF8.GetString($rawBytes)
  $parts = $text -split "`r`n`r`n", 2
  if ($parts.Count -lt 2) { return $text }
  $header = $parts[0]
  $bodyText = $parts[1]

  if ($header -match 'Transfer-Encoding:\s*chunked') {
    # chunk sizes are byte counts: re-read the body from the byte array
    $bodyStart = $text.IndexOf("`r`n`r`n") + 4
    $sb = New-Object System.Text.StringBuilder
    $offset = $bodyStart
    while ($offset -lt $rawBytes.Length) {
      $lineEnd = -1
      for ($i = $offset; $i -lt $rawBytes.Length - 1; $i++) {
        if ($rawBytes[$i] -eq 13 -and $rawBytes[$i + 1] -eq 10) { $lineEnd = $i; break }
      }
      if ($lineEnd -lt 0) { break }
      $sizeLine = [System.Text.Encoding]::UTF8.GetString($rawBytes, $offset, $lineEnd - $offset)
      $sizeHex = ($sizeLine -split ';')[0].Trim()
      $size = 0
      if (-not [int]::TryParse($sizeHex, [System.Globalization.NumberStyles]::HexNumber, $null, [ref]$size)) { break }
      if ($size -eq 0) { break }
      $start = $lineEnd + 2
      if ($start + $size -gt $rawBytes.Length) { break }
      $null = $sb.Append([System.Text.Encoding]::UTF8.GetString($rawBytes, $start, $size))
      $offset = $start + $size
      if ($offset + 1 -lt $rawBytes.Length -and $rawBytes[$offset] -eq 13) { $offset += 2 }
    }
    $bodyText = $sb.ToString()
  }

  try { return ($bodyText | ConvertFrom-Json) } catch { return $bodyText }
}

switch ($Command) {
  'version' { Invoke-PipeRequest -Method GET -Path '/version' | ConvertTo-Json -Depth 5 }
  'raw' { Invoke-PipeRequest -Method GET -Path '/proxies' }
  'proxies' {
    $p = Invoke-PipeRequest -Method GET -Path '/proxies'
    foreach ($prop in $p.proxies.PSObject.Properties) {
      $v = $prop.Value
      if ($null -ne $v -and $v.type -in @('Selector', 'URLTest', 'Fallback')) {
        "{0,-26} type={1,-9} now='{2}' options={3}" -f $prop.Name, $v.type, $v.now, (@($v.all).Count)
      }
    }
  }
  'current' {
    $p = Invoke-PipeRequest -Method GET -Path '/proxies'
    foreach ($prop in $p.proxies.PSObject.Properties) {
      $v = $prop.Value
      if ($null -ne $v -and $v.type -in @('Selector', 'URLTest', 'Fallback') -and $v.now) {
        "group={0}  node={1}" -f $prop.Name, $v.now
      }
    }
  }
  'nodes' {
    $p = Invoke-PipeRequest -Method GET -Path '/proxies'
    foreach ($prop in $p.proxies.PSObject.Properties) {
      $v = $prop.Value
      if ($null -ne $v -and $v.type -eq 'Selector') {
        "--- {0} (now={1})" -f $prop.Name, $v.now
        foreach ($option in @($v.all)) { "    $option" }
      }
    }
  }
  'switch' {
    if (-not $Group -or -not $Node) { Write-Error 'switch needs -Group and -Node'; exit 2 }
    $enc = [System.Uri]::EscapeDataString($Group)
    Invoke-PipeRequest -Method PUT -Path "/proxies/$enc" -Body @{ name = $Node } | ConvertTo-Json -Depth 5
  }
}
