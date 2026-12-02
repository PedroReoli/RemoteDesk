# Parear o RemoteDesk com o ChatGPT no Windows

1. No RemoteDesk, abra **Configurações → Pareamento MCP** e clique em **Gerar servidor local**.
2. Clique em **Túnel do ChatGPT (.ps1)** para escolher onde salvar o assistente. Instale o [tunnel-client oficial](https://github.com/openai/tunnel-client/releases) e deixe o executável no PATH do Windows.
3. Clique em **Copiar configuração privada**. Na pasta onde salvou o arquivo, execute `.\parear-remotedesk.ps1` no PowerShell 7.2 ou mais recente. Informe o ID e a chave de execução do túnel quando solicitados.
4. No ChatGPT Web, abra **Plugins → Adicionar servidor MCP personalizado → Túnel**. Selecione o mesmo túnel e peça ao plugin para consultar o estado do RemoteDesk.

O workspace precisa permitir servidores MCP personalizados e estar associado ao túnel. O ID e a chave vêm da organização OpenAI. O formulário de upload de ZIP é para pacotes de plugin, enquanto a conexão privada do RemoteDesk usa **Túnel**. Consulte a [configuração do Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels).

## VS Code

Com o servidor em execução, use **VS Code (.json)** e salve como `.vscode/mcp.json` em um workspace sem um arquivo existente. Para um workspace que já tenha a configuração, salve em outro local e mescle as entradas de `servers` e `inputs`. Ao conectar pelo cliente Local do VS Code, cole a chave temporária quando solicitada. O [cliente Copilot usa outro formato para credenciais](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

Os dois arquivos são exportados sem credenciais. **Agentes** aparece quando um cliente lista as ferramentas. O servidor disponibiliza `remotedesk_status`. A chave expira em 30 minutos ou ao encerrar o servidor. Ao reiniciar, exporte novamente o JSON do VS Code para obter a porta atual.
