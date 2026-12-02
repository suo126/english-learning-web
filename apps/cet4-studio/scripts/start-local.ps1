param(
  [int]$Port = 3000,
  [switch]$Restart,
  [switch]$OpenBrowser
)

$ErrorActionPreference = "Stop"

$AppDir = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$DataDir = Join-Path $AppDir "data"
$PidFile = Join-Path $DataDir "server.pid"
$LogFile = Join-Path $DataDir "server.log"

if (-not (Test-Path $DataDir)) {
  New-Item -ItemType Directory -Path $DataDir -Force | Out-Null
}

function Get-ListeningPid([int]$ListenPort) {
  $conn = Get-NetTCPConnection -LocalPort $ListenPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($conn) { return [int]$conn.OwningProcess }
  return $null
}

function Get-LanIp {
  try {
    $ip = Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
      Where-Object {
        $_.IPAddress -notlike "127.*" -and
        $_.IPAddress -notlike "169.254.*" -and
        $_.InterfaceAlias -notmatch "Loopback|WSL|vEthernet|Docker|Hyper-V"
      } |
      Select-Object -First 1 -ExpandProperty IPAddress
    return $ip
  } catch {
    return $null
  }
}

$existingPid = Get-ListeningPid $Port
if ($existingPid) {
  if ($Restart) {
    Write-Host "[CET-4 Studio] Stopping existing server on port $Port (PID $existingPid)..."
    Stop-Process -Id $existingPid -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
  } else {
    Set-Content -Path $PidFile -Value $existingPid -Encoding ASCII
    $lanIp = Get-LanIp
    Write-Host "[CET-4 Studio] Already running independently on port $Port (PID $existingPid)."
    Write-Host "  Local : http://localhost:$Port"
    if ($lanIp) { Write-Host "  LAN   : http://${lanIp}:$Port" }
    if ($OpenBrowser) { Start-Process "http://localhost:$Port" }
    exit 0
  }
}

# Build automatically if .next/BUILD_ID is missing
$buildIdPath = Join-Path $AppDir ".next\BUILD_ID"
if (-not (Test-Path $buildIdPath)) {
  Write-Host "[CET-4 Studio] Production build missing. Running pnpm build..."
  Push-Location $AppDir
  try {
    & pnpm build
    if ($LASTEXITCODE -ne 0) {
      throw "pnpm build failed with exit code $LASTEXITCODE"
    }
  } finally {
    Pop-Location
  }
}

$nodeExe = (Get-Command node -ErrorAction Stop).Source
Push-Location $AppDir
try {
  $nextBin = (& $nodeExe -e "console.log(require.resolve('next/dist/bin/next'))").Trim()
} finally {
  Pop-Location
}

if (-not $nextBin -or -not (Test-Path $nextBin)) {
  throw "Could not resolve next/dist/bin/next from $AppDir"
}

$timestamp = Get-Date -Format "yyyy-MM-dd HH:mm:ss"
Add-Content -Path $LogFile -Value "`r`n=== [$timestamp] Starting CET-4 Studio on port $Port ==="

# Spawn completely detached via WMI Win32_Process so it lives outside T3/terminal job objects
$cmdLine = "cmd.exe /c `"`"$nodeExe`" `"$nextBin`" start -H 0.0.0.0 -p $Port >> `"$LogFile`" 2>&1`""
$launched = $false
try {
  $startup = New-CimInstance -ClassName Win32_ProcessStartup -Property @{ ShowWindow = [uint16]0 } -ClientOnly
  $res = Invoke-CimMethod -ClassName Win32_Process -MethodName Create -Arguments @{
    CommandLine = $cmdLine
    CurrentDirectory = $AppDir
    ProcessStartupInformation = $startup
  }
  if ($res.ReturnValue -eq 0) {
    $launched = $true
  }
} catch {
  $launched = $false
}

if (-not $launched) {
  Start-Process -FilePath $nodeExe `
    -ArgumentList "`"$nextBin`"", "start", "-H", "0.0.0.0", "-p", "$Port" `
    -WorkingDirectory $AppDir `
    -WindowStyle Hidden `
    -RedirectStandardOutput $LogFile `
    -RedirectStandardError (Join-Path $DataDir "server.err.log") | Out-Null
}

# Poll until server responds HTTP 200
$ready = $false
$listenPid = $null
for ($i = 0; $i -lt 40; $i++) {
  Start-Sleep -Milliseconds 500
  $listenPid = Get-ListeningPid $Port
  if ($listenPid) {
    try {
      $resp = Invoke-WebRequest -Uri "http://127.0.0.1:$Port/api/papers" -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) {
        $ready = $true
        break
      }
    } catch {
      # still warming up
    }
  }
}

if (-not $ready) {
  Write-Error "[CET-4 Studio] Server failed to become ready on port $Port within 20s. Check $LogFile"
  exit 1
}

Set-Content -Path $PidFile -Value $listenPid -Encoding ASCII
$lanIp = Get-LanIp

Write-Host "[CET-4 Studio] Started independently (detached from T3 / terminal)."
Write-Host "  PID   : $listenPid"
Write-Host "  Local : http://localhost:$Port"
if ($lanIp) {
  Write-Host "  LAN   : http://${lanIp}:$Port"
}
Write-Host "  Log   : $LogFile"

if ($OpenBrowser) {
  Start-Process "http://localhost:$Port"
}
