param(
  [int]$Port = 3000
)

$ErrorActionPreference = "SilentlyContinue"

$AppDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$PidFile = Join-Path $AppDir "data\server.pid"

$stopped = $false

if (Test-Path $PidFile) {
  $savedPid = (Get-Content $PidFile -Raw).Trim()
  if ($savedPid -match '^\d+$') {
    $proc = Get-Process -Id ([int]$savedPid) -ErrorAction SilentlyContinue
    if ($proc) {
      Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue
      Write-Host "[CET-4 Studio] Stopped process PID $($proc.Id)."
      $stopped = $true
    }
  }
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
}

$conns = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
foreach ($c in $conns) {
  if ($c.OwningProcess -gt 0) {
    Stop-Process -Id $c.OwningProcess -Force -ErrorAction SilentlyContinue
    Write-Host "[CET-4 Studio] Stopped listener on port $Port (PID $($c.OwningProcess))."
    $stopped = $true
  }
}

if (-not $stopped) {
  Write-Host "[CET-4 Studio] No running server found on port $Port."
}
