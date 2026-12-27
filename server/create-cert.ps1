param(
  [Parameter(Mandatory = $true)]
  [string]$LanIp
)

$ErrorActionPreference = 'Stop'
$mkcert = Get-Command mkcert -ErrorAction SilentlyContinue
if (-not $mkcert) {
  Write-Error 'mkcert wurde nicht gefunden. Installiere zuerst mkcert aus dem offiziellen GitHub-Repository und starte dieses Skript erneut.'
  exit 2
}
if ($LanIp -notmatch '^\d{1,3}(\.\d{1,3}){3}$') {
  Write-Error 'LanIp muss die lokale IPv4-Adresse des Windows-PCs sein.'
  exit 2
}
$answer = Read-Host 'Das Skript installiert eine lokale mkcert-CA in deinem Windows-Benutzerzertifikatsspeicher und erstellt Serverzertifikate. Fortfahren? (J/N)'
if ($answer -notmatch '^(J|j|Y|y)$') { Write-Output 'Abgebrochen.'; exit 0 }
$localDir = Join-Path $PSScriptRoot 'local'
New-Item -ItemType Directory -Path $localDir -Force | Out-Null
& $mkcert.Source -install
if ($LASTEXITCODE -ne 0) { throw 'mkcert konnte die lokale Zertifizierungsstelle nicht installieren.' }
& $mkcert.Source -cert-file (Join-Path $localDir 'jarvis-lan.pem') -key-file (Join-Path $localDir 'jarvis-lan-key.pem') $LanIp $env:COMPUTERNAME
if ($LASTEXITCODE -ne 0) { throw 'mkcert konnte das LAN-Serverzertifikat nicht erstellen.' }
$caRoot = (& $mkcert.Source -CAROOT).Trim()
if ($LASTEXITCODE -ne 0) { throw 'mkcert konnte den Speicherort seiner CA nicht melden.' }
Copy-Item -LiteralPath (Join-Path $caRoot 'rootCA.pem') -Destination (Join-Path $localDir 'rootCA.pem') -Force
Write-Output "Zertifikate erstellt in $localDir. Die private Schlüsseldatei jarvis-lan-key.pem darf nicht weitergegeben werden."
Write-Output 'rootCA.pem ist öffentlich, aber das iPhone muss dieses Zertifikat ausdrücklich als Root vertrauen.'
