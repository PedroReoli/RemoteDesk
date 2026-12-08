[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [string] $InstallerPath,

    [string] $KeyDirectory = $env:REMOTEDESK_UPDATER_KEY_DIRECTORY
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

$localConfig = Join-Path $PSScriptRoot '../../.privado/vps-ops.json'
if ([string]::IsNullOrWhiteSpace($KeyDirectory) -and (Test-Path -LiteralPath $localConfig)) {
    $settings = Get-Content -Raw -LiteralPath $localConfig | ConvertFrom-Json -AsHashtable
    $KeyDirectory = $settings['updaterKeyDirectory']
}

if ([string]::IsNullOrWhiteSpace($KeyDirectory)) {
    throw 'Configure REMOTEDESK_UPDATER_KEY_DIRECTORY ou informe -KeyDirectory.'
}

$root = (Resolve-Path (Join-Path $PSScriptRoot '../..')).Path
$version = (Get-Content -Raw -LiteralPath (Join-Path $root 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+$') {
    throw 'Versão de release inválida.'
}
$installer = Get-Item -LiteralPath $InstallerPath
if ($installer.PSIsContainer -or $installer.Name -cne "Domus RemoteDesk_${version}_x64-setup.exe") {
    throw "Escolha o instalador NSIS x64 da versão $version."
}
if (Test-Path -LiteralPath "$($installer.FullName).sig") {
    throw 'O instalador já tem uma assinatura. Gere um novo bundle limpo antes de assinar novamente.'
}

$publicKey = (Get-Content -Raw -LiteralPath (Join-Path $root 'apps/desktop/src-tauri/keys/update.pub')).Trim()
$vaultPublicKey = (Get-Content -Raw -LiteralPath (Join-Path $KeyDirectory 'release.key.pub')).Trim()
if ($publicKey -cne $vaultPublicKey) {
    throw 'A chave no cofre não corresponde à chave pública incorporada no RemoteDesk.'
}

$secretFile = (Resolve-Path -LiteralPath (Join-Path $KeyDirectory 'release.key')).Path
$password = ConvertTo-SecureString -String (Get-Content -Raw -LiteralPath (Join-Path $KeyDirectory 'passphrase.dpapi'))
$address = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($password)
try {
    $start = [Diagnostics.ProcessStartInfo]::new()
    $start.FileName = Get-Command node -CommandType Application | Select-Object -First 1 -ExpandProperty Source
    $start.WorkingDirectory = $root
    $start.UseShellExecute = $false
    $start.CreateNoWindow = $true
    $null = $start.Environment.Remove('TAURI_SIGNING_PRIVATE_KEY')
    $start.Environment['TAURI_SIGNING_PRIVATE_KEY_PATH'] = $secretFile
    $start.Environment['TAURI_SIGNING_PRIVATE_KEY_PASSWORD'] = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($address)
    foreach ($argument in @('apps/desktop/node_modules/@tauri-apps/cli/tauri.js', 'signer', 'sign', '--app-version', $version, $installer.FullName)) {
        $start.ArgumentList.Add($argument)
    }
    try {
        $signer = [Diagnostics.Process]::Start($start)
    } finally {
        $null = $start.Environment.Remove('TAURI_SIGNING_PRIVATE_KEY_PASSWORD')
    }
    try {
        $signer.WaitForExit()
        if ($signer.ExitCode -ne 0 -or !(Test-Path -LiteralPath "$($installer.FullName).sig")) {
            throw 'O assinador Tauri não gerou a assinatura da atualização.'
        }
    } finally {
        $signer.Dispose()
    }
} finally {
    [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($address)
    $password.Dispose()
}
