# Parear o RemoteDesk com o ChatGPT no Windows

1. Crie ou selecione um **Secure MCP Tunnel** nas [configurações da OpenAI Platform](https://platform.openai.com/settings/organization/tunnels). Associe o túnel ao workspace do ChatGPT e obtenha uma chave de execução com permissão de uso. Consulte o [guia oficial do túnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) se precisar configurar as permissões.
2. Instale o [cliente oficial](https://github.com/openai/tunnel-client/releases) para Windows. O RemoteDesk procura `tunnel-client-runtime.exe` em `%LOCALAPPDATA%\Programs\OpenAI\tunnel-client` ou `tunnel-client.exe` no PATH. Em **Configurações → Pareamento MCP → ChatGPT Web**, informe o ID e a chave de execução e clique em **Iniciar e abrir ChatGPT**. A chave é passada ao cliente em memória durante a execução.
3. O RemoteDesk copia o ID e abre **Plugins** no navegador padrão. No ChatGPT Web, clique em **Adicionar servidor MCP personalizado**, escolha **Túnel** e cole o ID que começa com `tunnel_`. Em **Autenticação**, selecione **Sem autenticação**. A autorização do túnel no workspace e a autenticação do trecho local já são tratadas pelo cliente.
4. Peça ao plugin para consultar o estado do RemoteDesk. O processo do túnel iniciado, por si só, não confirma a conexão. Valide pela chamada à ferramenta `remotedesk_status`.

O endereço `127.0.0.1` é o destino local do cliente do túnel dentro do Windows. A conexão do ChatGPT usa o ID fornecido pela OpenAI Platform. Fechar a janela do RemoteDesk, encerrar o servidor MCP ou expirar o pareamento encerra a conexão local.

**Execução manual.** Em **Clientes locais e exportação manual**, inicie o servidor local, copie a configuração privada e exporte o assistente `.ps1`. Na pasta escolhida, execute `.\parear-remotedesk.ps1` no PowerShell 7.2 ou mais recente. Informe o ID e a chave do túnel quando solicitado.

## VS Code

Com o servidor em execução, use **VS Code (.json)** e salve como `.vscode/mcp.json` em um workspace sem um arquivo existente. Para um workspace que já tenha a configuração, salve em outro local e mescle as entradas de `servers` e `inputs`. Ao conectar pelo cliente Local do VS Code, cole a chave temporária quando solicitada. O [cliente Copilot usa outro formato para credenciais](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

Os dois arquivos são exportados sem credenciais. **Agentes** aparece quando um cliente lista as ferramentas. O servidor disponibiliza `remotedesk_status`. A chave expira em 30 minutos ou ao encerrar o servidor. Ao reiniciar, exporte novamente o JSON do VS Code para obter a porta atual.
