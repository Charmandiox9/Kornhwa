<#
.SYNOPSIS
  Sube un archivo .zip de obra (bundle completo o lote de capítulos) a Kornhwa vía SSH con jump host,
  evitando el límite de 100 MB de Cloudflare.

.EXAMPLE
  # Subir un bundle exportado desde Kornhwa (obra completa + metadatos + portadas + capítulos):
  .\scripts\upload-bundle-ssh.ps1 -ZipPath "C:\Users\Charm\Downloads\mi-obra-export.zip"

.EXAMPLE
  # Subir capítulos por lotes a una obra existente:
  .\scripts\upload-bundle-ssh.ps1 -ZipPath "C:\Users\Charm\Downloads\capitulos.zip" -Mode chapters -WorkId "cm..."

.EXAMPLE
  # Pasar la cookie desde variable de entorno (sin escribirla en el historial):
  $env:KORNHWA_SESSION_COOKIE = "valor-de-la-cookie"
  .\scripts\upload-bundle-ssh.ps1 -ZipPath "C:\Users\Charm\Downloads\mi-obra-export.zip"
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string]$ZipPath,

  [ValidateSet("bundle", "chapters")]
  [string]$Mode = "bundle",

  [string]$WorkId = "",

  [string]$Cookie = $env:KORNHWA_SESSION_COOKIE,

  [string]$CookieName = "__Secure-better-auth.session_token",

  [string]$JumpHost = "vm@146.83.128.60:22280",

  [string]$TargetHost = "superserver3000@172.16.23.197",

  [string]$AppHost = "kornhwa-staging.didg.cl"
)

$ErrorActionPreference = "Stop"

if (-not (Test-Path -LiteralPath $ZipPath -PathType Leaf)) {
  throw "No se encontró el archivo ZIP: $ZipPath"
}

if ($ZipPath -notmatch '\.zip$') {
  throw "El archivo debe tener extensión .zip: $ZipPath"
}

if ($Mode -eq "chapters" -and [string]::IsNullOrWhiteSpace($WorkId)) {
  throw "Para -Mode chapters debes indicar -WorkId <id-de-la-obra>."
}

if ([string]::IsNullOrWhiteSpace($Cookie)) {
  $secure = Read-Host -AsSecureString "Pega el Value de la cookie $CookieName"
  $ptr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($secure)
  try {
    $Cookie = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($ptr)
  } finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($ptr)
  }
}

if ([string]::IsNullOrWhiteSpace($Cookie)) {
  throw "La cookie de sesión está vacía."
}

$fileInfo = Get-Item -LiteralPath $ZipPath
$sizeMb = [Math]::Round($fileInfo.Length / 1MB, 1)
$stamp = Get-Date -Format "yyyyMMdd-HHmmss"
$remoteTemp = "/tmp/kornhwa-upload-$stamp.zip"

$endpoint = if ($Mode -eq "bundle") {
  "/api/studio/works/import-bundle"
} else {
  "/api/studio/works/$WorkId/import-zip"
}

Write-Host "==> Archivo: $($fileInfo.Name) ($sizeMb MB)"
Write-Host "==> Destino: http://127.0.0.1$endpoint (Host: $AppHost)"
Write-Host "==> Paso 1/3: Subiendo ZIP a ${TargetHost}:${remoteTemp} ..."

scp -J $JumpHost "$($fileInfo.FullName)" "${TargetHost}:${remoteTemp}"
if ($LASTEXITCODE -ne 0) {
  throw "Falló scp (código $LASTEXITCODE)."
}

Write-Host "==> Paso 2/3: Enviando ZIP a la API local (sin pasar por Cloudflare) ..."

$cookieHeader = "$CookieName=$Cookie"
$remoteCmd = "curl -sS -w '\nHTTP_STATUS:%{http_code}\n' -X POST 'http://127.0.0.1$endpoint' -H 'Host: $AppHost' -H 'X-Kornhwa: studio' -H 'Cookie: $cookieHeader' -F 'file=@$remoteTemp'; status=`$?; rm -f '$remoteTemp'; exit `$status"

$output = ssh -J $JumpHost $TargetHost $remoteCmd
$sshExit = $LASTEXITCODE

Write-Host "==> Paso 3/3: Temporal remoto eliminado."
Write-Host ""
Write-Host ($output -join "`n")

if ($sshExit -ne 0) {
  throw "Falló la llamada SSH/curl (código $sshExit)."
}

$statusLine = ($output | Where-Object { $_ -match '^HTTP_STATUS:\d+$' } | Select-Object -Last 1)
if ($statusLine -match '^HTTP_STATUS:(\d+)$') {
  $httpCode = [int]$Matches[1]
  if ($httpCode -lt 200 -or $httpCode -ge 300) {
    throw "La API respondió HTTP $httpCode."
  }
  Write-Host "`nListo (HTTP $httpCode)."
}
