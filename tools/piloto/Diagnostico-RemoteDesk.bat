@echo off
setlocal
title Diagnostico do piloto RemoteDesk
set "RD_DIAGNOSTIC_SOURCE=%~f0"
echo Este diagnostico consulta o IP publico e testa a API e o relay.
echo Gera um TXT local. Nao instala programas nem envia o relatorio.
powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$text = Get-Content -LiteralPath $env:RD_DIAGNOSTIC_SOURCE -Raw; & ([scriptblock]::Create(($text -split '(?m)^# POWERSHELL\r?$', 2)[1]))"
if errorlevel 1 echo Nao foi possivel concluir o diagnostico.
pause
exit /b
# POWERSHELL
$ErrorActionPreference = 'Stop'
$report = [System.Collections.Generic.List[string]]::new()
$report.Add('RemoteDesk - diagnostico para liberar o piloto')
$report.Add('Data UTC: ' + [DateTime]::UtcNow.ToString('o'))
try {
    $os = Get-CimInstance Win32_OperatingSystem
    $report.Add('Windows: ' + $os.Caption + '; versao ' + $os.Version + '; ' + $os.OSArchitecture)
} catch { $report.Add('Windows: nao identificado') }
try {
    $public = ([string](Invoke-RestMethod -Uri 'https://api4.ipify.org' -TimeoutSec 10)).Trim()
    $ip = [System.Net.IPAddress]::Parse($public)
    if ($ip.AddressFamily -ne [System.Net.Sockets.AddressFamily]::InterNetwork) { throw 'IPv4 esperado' }
    $report.Add('IPv4 publico para liberacao: ' + $ip.IPAddressToString)
} catch { $report.Add('IPv4 publico: consulta indisponivel; informar manualmente') }
try {
    $ready = Invoke-RestMethod -Uri 'https://desk.reolicodeapi.com/readyz' -TimeoutSec 10
    $report.Add('API HTTPS: ' + $ready.status)
} catch { $report.Add('API HTTPS: falhou') }
$tcp = New-Object System.Net.Sockets.TcpClient
try {
    $pending = $tcp.ConnectAsync('desk.reolicodeapi.com', 3002)
    if (-not $pending.Wait(6000)) { throw 'Timeout' }
    $tls = New-Object System.Net.Security.SslStream($tcp.GetStream(), $false)
    try {
        $auth = $tls.AuthenticateAsClientAsync('desk.reolicodeapi.com')
        if (-not $auth.Wait(6000)) { throw 'Timeout TLS' }
        $report.Add('Relay TLS 3002: conectado; certificado confiavel; ' + $tls.SslProtocol)
    } finally { $tls.Dispose() }
} catch { $report.Add('Relay TLS 3002: indisponivel ou IP ainda nao liberado') }
finally { $tcp.Dispose() }
$report.Add('Este resultado nao comprova uma sessao remota VIEW/CONTROL.')
$report.Add('O IP pode mudar. Execute novamente na rede que sera usada no teste.')
$name = 'RemoteDesk-diagnostico-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt'
$path = Join-Path (Split-Path -Parent $env:RD_DIAGNOSTIC_SOURCE) $name
try { $report | Set-Content -LiteralPath $path -Encoding UTF8 }
catch {
    $path = Join-Path ([Environment]::GetFolderPath('Desktop')) $name
    $report | Set-Content -LiteralPath $path -Encoding UTF8
}
$report | ForEach-Object { Write-Host $_ }
Write-Host ('Relatorio salvo em: ' + $path)
