#Requires -Version 7.2
$ErrorActionPreference = 'Stop'
$clientPath = Join-Path $env:LOCALAPPDATA 'Programs/OpenAI/tunnel-client/tunnel-client-runtime.exe'
if (-not (Test-Path -LiteralPath $clientPath -PathType Leaf)) {
    $clientPath = (Get-Command tunnel-client.exe -CommandType Application -ErrorAction SilentlyContinue).Source
}
if (-not $clientPath) { throw 'Instale o tunnel-client oficial.' }
$pairing = Get-Clipboard -Raw | ConvertFrom-Json
if ($pairing.url -cnotmatch '^http://127\.0\.0\.1:\d{1,5}/mcp$' -or $pairing.key -cnotmatch '^[A-Za-z0-9_-]{43}$') {
    throw 'No RemoteDesk, clique em Copiar configuração privada antes de iniciar.'
}
$tunnel = Read-Host 'ID do Secure MCP Tunnel'
if ($tunnel -cnotmatch '^tunnel_(?:[a-z0-9]{4}_)?[a-z0-9]{32}$') { throw 'ID de túnel inválido.' }
$start = [Diagnostics.ProcessStartInfo]::new($clientPath)
$start.UseShellExecute = $false
$start.ArgumentList.Add('run')
$start.Environment['CONTROL_PLANE_TUNNEL_ID'] = $tunnel
$start.Environment['CONTROL_PLANE_BASE_URL'] = 'https://api.openai.com'
$start.Environment['MCP_SERVER_URL'] = $pairing.url
$start.Environment['REMOTEDESK_MCP_KEY'] = $pairing.key
$start.Environment['MCP_EXTRA_HEADERS'] = 'X-RemoteDesk-Pairing: env:REMOTEDESK_MCP_KEY'
$start.Environment['MCP_OAUTH_DISCOVERY'] = 'disabled'
$start.Environment['HEALTH_LISTEN_ADDR'] = '127.0.0.1:0'
$start.Environment['NO_PROXY'] = (@($env:NO_PROXY, '127.0.0.1') | Where-Object { $_ }) -join ','
$start.Environment['CONTROL_PLANE_API_KEY'] = Read-Host 'Chave de execução do túnel' -MaskInput
try {
    $process = [Diagnostics.Process]::Start($start)
    $process.WaitForExit()
    exit $process.ExitCode
} finally {
    if ($process) {
        if (-not $process.HasExited) { $process.Kill() }
        $process.Dispose()
    }
}
