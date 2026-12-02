param(
  [int]$Port = 3000
)

$conn = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $conn) {
  Write-Host "[CET-4 Studio] STOPPED (nothing listening on port $Port)."
  exit 1
}

$listenPid = [int]$conn.OwningProcess
$proc = Get-Process -Id $listenPid -ErrorAction SilentlyContinue
$healthy = $false
try {
  $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/papers" -UseBasicParsing -TimeoutSec 3
  if ($resp.StatusCode -eq 200) { $healthy = $true }
} catch {
  $healthy = $false
}

Write-Host "[CET-4 Studio] RUNNING"
Write-Host "  PID     : $listenPid ($($proc.ProcessName))"
Write-Host "  Health  : $(if ($healthy) { 'OK (HTTP 200)' } else { 'UNHEALTHY' })"
Write-Host "  URL     : http://localhost:$Port"
exit $(if ($healthy) { 0 } else { 1 })
