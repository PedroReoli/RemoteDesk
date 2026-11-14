[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string] $OutputConfigPath
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$encoded = $env:WINDOWS_SIGNING_PFX_BASE64
$passwordText = $env:WINDOWS_SIGNING_PFX_PASSWORD
$expectedSubject = $env:WINDOWS_SIGNING_SUBJECT
$timestampUrl = $env:WINDOWS_TIMESTAMP_URL
$timestampMode = $env:WINDOWS_TIMESTAMP_MODE

foreach ($entry in @{
  WINDOWS_SIGNING_PFX_BASE64 = $encoded
  WINDOWS_SIGNING_PFX_PASSWORD = $passwordText
  WINDOWS_SIGNING_SUBJECT = $expectedSubject
  WINDOWS_TIMESTAMP_URL = $timestampUrl
}.GetEnumerator()) {
  if ([string]::IsNullOrWhiteSpace($entry.Value)) {
    throw "$($entry.Key) is required for a signed Windows build."
  }
}

$timestamp = [Uri] $timestampUrl
if (-not $timestamp.IsAbsoluteUri -or $timestamp.Scheme -ne 'https') {
  throw 'WINDOWS_TIMESTAMP_URL must be an absolute HTTPS URL.'
}
if ([string]::IsNullOrWhiteSpace($timestampMode)) { $timestampMode = 'rfc3161' }
if ($timestampMode -notin @('rfc3161', 'authenticode')) {
  throw 'WINDOWS_TIMESTAMP_MODE must be rfc3161 or authenticode.'
}

try {
  $bytes = [Convert]::FromBase64String($encoded)
} catch {
  throw 'WINDOWS_SIGNING_PFX_BASE64 is not valid base64.'
}
if ($bytes.Length -eq 0 -or $bytes.Length -gt 1MB) {
  throw 'The signing PFX has an invalid size.'
}

$pfxPath = Join-Path ([IO.Path]::GetTempPath()) "remotedesk-$([Guid]::NewGuid().ToString('N')).pfx"
$imported = @()
$completed = $false
try {
  [IO.File]::WriteAllBytes($pfxPath, $bytes)
  $securePassword = ConvertTo-SecureString $passwordText -AsPlainText -Force
  $imported = @(Import-PfxCertificate -FilePath $pfxPath -CertStoreLocation 'Cert:\CurrentUser\My' -Password $securePassword -Exportable:$false)
  $codeSigningOid = '1.3.6.1.5.5.7.3.3'
  $candidates = @($imported | Where-Object {
    $_.HasPrivateKey -and @($_.EnhancedKeyUsageList | ForEach-Object { $_.ObjectId.Value }) -contains $codeSigningOid
  })
  if ($candidates.Count -ne 1) {
    throw 'The PFX must contain exactly one private code-signing certificate.'
  }
  $certificate = $candidates[0]
  $now = Get-Date
  if ($certificate.NotBefore -gt $now -or $certificate.NotAfter -le $now) {
    throw 'The code-signing certificate is not currently valid.'
  }
  if ($certificate.Subject -cne $expectedSubject) {
    throw 'The code-signing certificate subject does not match WINDOWS_SIGNING_SUBJECT.'
  }

  $parent = Split-Path -Parent $OutputConfigPath
  if ([string]::IsNullOrWhiteSpace($parent) -or -not (Test-Path -LiteralPath $parent -PathType Container)) {
    throw 'The signing configuration parent directory does not exist.'
  }
  @{
    bundle = @{
      windows = @{
        certificateThumbprint = $certificate.Thumbprint
        digestAlgorithm = 'sha256'
        timestampUrl = $timestamp.AbsoluteUri
        tsp = $timestampMode -eq 'rfc3161'
      }
    }
  } | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $OutputConfigPath -Encoding utf8
  $completed = $true
  Write-Output $certificate.Thumbprint
} finally {
  if (-not $completed) {
    foreach ($certificate in $imported | Where-Object { $_.HasPrivateKey }) {
      Remove-Item -LiteralPath "Cert:\CurrentUser\My\$($certificate.Thumbprint)" -Force -ErrorAction SilentlyContinue
    }
  }
  [Array]::Clear($bytes, 0, $bytes.Length)
  if (Test-Path -LiteralPath $pfxPath) { Remove-Item -LiteralPath $pfxPath -Force }
}
