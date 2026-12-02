# Parear o RemoteDesk com o ChatGPT no Windows

1. No RemoteDesk, abra **Configurações → Pareamento MCP**, clique em **Gerar servidor local** e em **Copiar configuração privada**.
2. No mesmo Windows, use o [tunnel-client oficial](https://github.com/openai/tunnel-client/releases). No PowerShell 7, execute na pasta do cliente. Substitua o ID pelo túnel da sua organização e informe a chave de execução quando solicitada.

   ```powershell
   $noProxy = $env:NO_PROXY
   $pairing = Get-Clipboard -Raw | ConvertFrom-Json
   if ($pairing.url -cnotmatch '^http://127\.0\.0\.1:\d{1,5}/mcp$' -or $pairing.key -cnotmatch '^[A-Za-z0-9_-]{43}$') {
     throw 'Copie a configuração privada no RemoteDesk.'
   }
   try {
     $env:CONTROL_PLANE_TUNNEL_ID = '<tunnel_id>'
     $env:MCP_SERVER_URL = $pairing.url
     $env:REMOTEDESK_MCP_KEY = $pairing.key
     $env:MCP_EXTRA_HEADERS = 'X-RemoteDesk-Pairing: env:REMOTEDESK_MCP_KEY'
     $env:MCP_OAUTH_DISCOVERY = 'disabled'
     $env:NO_PROXY = (@($noProxy, '127.0.0.1') | Where-Object { $_ }) -join ','
     $env:CONTROL_PLANE_API_KEY = Read-Host 'Chave de execução do túnel' -MaskInput
     .\tunnel-client.exe run
   } finally {
     Remove-Item Env:CONTROL_PLANE_API_KEY, Env:CONTROL_PLANE_TUNNEL_ID, Env:MCP_SERVER_URL, Env:REMOTEDESK_MCP_KEY, Env:MCP_EXTRA_HEADERS, Env:MCP_OAUTH_DISCOVERY -ErrorAction SilentlyContinue
     $env:NO_PROXY = $noProxy
     Remove-Variable pairing -ErrorAction SilentlyContinue
   }
   ```

3. No ChatGPT Web, abra **Plugins → Adicionar servidor MCP personalizado → Túnel**. Selecione o mesmo túnel e peça ao plugin para consultar o estado do RemoteDesk. **Agentes** aparece no RemoteDesk quando um cliente lista as ferramentas.

O workspace precisa permitir servidores MCP personalizados e estar associado ao túnel. O ID e a chave vêm da organização OpenAI. A [configuração do Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) descreve as permissões necessárias.

O servidor oferece a ferramenta `remotedesk_status`. Pare-o na tela **Agentes** ou feche a janela. A configuração expira em 30 minutos e muda ao iniciar de novo. Mantenha-a privada.
