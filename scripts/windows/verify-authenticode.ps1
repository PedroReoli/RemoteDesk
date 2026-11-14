[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [string] $InstallerPath,

  [Parameter(Mandatory = $true)]
  [string] $BinaryPath,

  [Parameter(Mandatory = $true)]
  [ValidateSet('signed', 'unsigned')]
  [string] $ExpectedState,

  [string] $ExpectedSubject = ''
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$installer = Get-Item -LiteralPath (Resolve-Path -LiteralPath $InstallerPath).Path
if ($installer.PSIsContainer -or $installer.Extension -ne '.exe') {
  throw 'InstallerPath must point to an executable.'
}
$directory = $installer.DirectoryName
$binary = (Resolve-Path -LiteralPath $BinaryPath).Path
if ($ExpectedState -eq 'signed' -and [string]::IsNullOrWhiteSpace($ExpectedSubject)) {
  throw 'ExpectedSubject is required for a signed build.'
}

$rows = foreach ($target in @($binary, $installer.FullName)) {
  $signature = Get-AuthenticodeSignature -LiteralPath $target
  if ($ExpectedState -eq 'signed') {
    if ($signature.Status -ne 'Valid') { throw "Authenticode is not valid for ${target}: $($signature.Status)" }
    if ($null -eq $signature.SignerCertificate -or $signature.SignerCertificate.Subject -cne $ExpectedSubject) {
      throw "Unexpected Authenticode publisher for $target."
    }
    if ($null -eq $signature.TimeStamperCertificate) { throw "Authenticode timestamp is missing for $target." }
  } elseif ($signature.Status -ne 'NotSigned') {
    throw "Unsigned test build has an unexpected signature state for ${target}: $($signature.Status)"
  }
  [PSCustomObject]@{
    File = Split-Path -Leaf $target
    Status = $signature.Status.ToString()
    Subject = if ($signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { 'none' }
    Thumbprint = if ($signature.SignerCertificate) { $signature.SignerCertificate.Thumbprint } else { 'none' }
    Timestamped = $null -ne $signature.TimeStamperCertificate
  }
}

$statusPath = Join-Path $directory 'SIGNING-STATUS.txt'
$rows | Format-Table -AutoSize | Out-String | Set-Content -LiteralPath $statusPath -Encoding utf8
$hash = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
"${hash}  $($installer.Name)" | Set-Content -LiteralPath (Join-Path $directory 'SHA256SUMS.txt') -Encoding utf8
$rows
