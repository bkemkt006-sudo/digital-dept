# 數位發展部申請單：本機啟動（不用安裝任何東西，關掉這個視窗就停止）
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$mime = @{ '.html'='text/html; charset=utf-8'; '.css'='text/css; charset=utf-8'; '.js'='application/javascript; charset=utf-8';
  '.json'='application/json; charset=utf-8'; '.pdf'='application/pdf'; '.png'='image/png'; '.svg'='image/svg+xml'; '.md'='text/plain; charset=utf-8'; '.gs'='text/plain; charset=utf-8' }
$listener = $null
foreach ($p in 8765..8775) {
  try { $l = New-Object System.Net.HttpListener; $l.Prefixes.Add("http://localhost:$p/"); $l.Start(); $listener = $l; $port = $p; break } catch { }
}
if (-not $listener) { Write-Host '找不到可用的連接埠（8765-8775），請關掉其他程式後再試。'; Read-Host '按 Enter 關閉'; exit 1 }
Write-Host ''
Write-Host "  申請單： http://localhost:$port/"
Write-Host "  後台：   http://localhost:$port/admin.html"
Write-Host ''
Write-Host '  這個視窗開著網站就能用，關掉就停止。'
Start-Process "http://localhost:$port/"
while ($listener.IsListening) {
  $ctx = $listener.GetContext()
  try {
    $rel = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if ($rel -eq '') { $rel = 'index.html' }
    $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($full.StartsWith($root, [StringComparison]::OrdinalIgnoreCase) -and (Test-Path -LiteralPath $full -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($full)
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $ctx.Response.ContentType = $(if ($mime.ContainsKey($ext)) { $mime[$ext] } else { 'application/octet-stream' })
      $ctx.Response.Headers.Add('Cache-Control', 'no-store')
      $ctx.Response.ContentLength64 = $bytes.Length
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $ctx.Response.StatusCode = 404 }
  } catch { try { $ctx.Response.StatusCode = 500 } catch { } }
  finally { try { $ctx.Response.Close() } catch { } }
}
