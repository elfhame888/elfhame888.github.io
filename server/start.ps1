$ErrorActionPreference = 'Stop'
$repoRoot = Split-Path -Parent $PSScriptRoot
$configPath = Join-Path $PSScriptRoot 'local\config.json'
if (-not (Test-Path -LiteralPath $configPath)) {
  Write-Error 'Konfiguration fehlt. Lies README.txt, erzeuge zuerst das lokale Zertifikat und führe dann node server/setup.mjs --lan-ip=<PC-IP> aus.'
  exit 2
}
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Write-Error 'Node.js 22 oder neuer wurde nicht gefunden.'
  exit 2
}
Set-Location -LiteralPath $repoRoot
& node server/jarvis-server.mjs
