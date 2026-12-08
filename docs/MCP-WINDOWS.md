# Parear o RemoteDesk no Windows

## No meu PC

### Teste temporário no ChatGPT Web

O assistente `scripts/windows/mcp-web-pilot.mjs` cria uma URL HTTPS temporária com o cloudflared e abre o RemoteDesk com OAuth configurado. Ele usa um túnel de rede da Cloudflare e dispensa a chave e o ID de túnel da OpenAI. Use o Node.js e o [cloudflared oficial](https://developers.cloudflare.com/tunnel/downloads/). Feche o RemoteDesk antes de executar:

```powershell
node scripts/windows/mcp-web-pilot.mjs 'C:\caminho\cloudflared.exe' "$env:LOCALAPPDATA\Domus RemoteDesk\domus-remotedesk.exe"
```

No app, abra **Agentes** e clique em **Ligar MCP**, depois **Opções → Copiar URL e abrir Plugins**. No ChatGPT Web, adicione um servidor MCP personalizado, selecione **URL do servidor** e **OAuth**, e cole a URL do app. Use o registro automático se for solicitado. Quando abrir a página **Conectar ao ChatGPT**, volte ao RemoteDesk e use **Copiar código OAuth**. Cole o código na página de autorização e confirme.

Você pode preparar o perfil com o MCP desligado. Depois que o cliente autenticar e inicializar, selecione o perfil na aba **Agentes** para autorizar o cliente indicado na tela. Esse clique é a aprovação local. **Completo** inclui todos os monitores atuais e as capacidades do catálogo para essa sessão. Use **Monitores** para mudar o foco ou revogar acesso. Para liberar leitura ou escrita de arquivos, autorize a pasta em **Pastas adicionais e catálogo de aplicativos → Adicionar pasta**.

Em **Permissões → Personalizado**, ajuste as opções no painel à direita. Use **Salvar escolha** para preparar o perfil ou **Confirmar perfil** se já houver um cliente conectado. Fechar o painel descarta as mudanças em edição.

Se Completo foi preparado e os monitores ainda estiverem impedidos, **Autorizar Completo nesta sessão** fica disponível na própria aba **Monitores**. A ferramenta MCP de seleção só alterna entre monitores já autorizados.

**Lembrar minhas escolhas neste PC** guarda o perfil, a duração e os monitores escolhidos. Para guardar também a autorização, conecte um cliente OAuth, marque **Ao autorizar, permitir retomada depois de sair** e selecione o perfil. Use **Sair com segurança** para gravar a autorização protegida pela conta do Windows.

Em **Agentes → Permissões**, marque **Mostrar a aura em gravações de tela** para
que a borda, a barra de atividade e os indicadores possam aparecer em gravadores
compatíveis. A escolha é local e começa desmarcada. Use a captura da área de
trabalho do gravador para incluir as janelas da aura.

Ao reabrir e ligar o MCP, a mesma identidade OAuth recupera o tempo restante, limitado a sete dias. O RemoteDesk revalida os monitores e cria uma nova lease. As pastas precisam ser autorizadas novamente. A pausa local permanece vigente. Em caso de encerramento forçado, autorize uma nova sessão.

O catálogo permanece estável durante a execução do servidor. A listagem e a atualização de schemas não concedem acesso. Se `remotedesk_get_permissions` mostrar `awaiting_local_consent`, selecione o perfil na aba **Agentes** e consulte as permissões novamente. Atualize o catálogo no cliente se ele continuar exibindo as ferramentas ou os argumentos de um release anterior.

Abra **Opções** para ver o endereço, o código OAuth e as opções de pareamento. **Manter MCP ligado na bandeja** vem marcado. Fechar e reabrir a janela mantém o servidor ativo e a autorização do mesmo cliente até expirar ou ser revogada. **Iniciar servidor neste PC ao abrir o RemoteDesk** controla a abertura de um servidor quando um novo processo começa.

Confira o estado na bandeja. **Desligar servidor MCP** ou **Encerrar sessão do agente** revoga o acesso e apaga a autorização guardada. Use **Remover autorização guardada** para cancelar só a retomada em outra execução. O terminal de auditoria fica ao final da tela **Agentes**.

Desde a 0.1.48, `remotedesk_git_history` lê até 30 commits e `remotedesk_git_diff_summary` informa arquivos alterados e contagens de linhas do Git. Ambos usam uma pasta Git autorizada para leitura. Atualize o catálogo do cliente para detectar os dois novos nomes se ele continuar mostrando 42 ferramentas.

O topo de **Agentes** mostra o cliente, o perfil ativo, quantos monitores estão autorizados e qual está em foco. Se o Completo estiver salvo e o cliente já tiver conectado, use **Autorizar Completo nesta sessão** no topo.

**Copiar diagnóstico** inclui versão, código, etapa, ID de correlação e tempos locais. O histórico no Windows mantém até 200 eventos dos últimos sete dias. Identidade do cliente, argumentos, mensagens livres, credenciais, caminhos e conteúdos da tela ficam fora do histórico e da cópia. Os percentis p50 e p95 se referem à versão atual e medem autorização e execução dentro do RemoteDesk. O tempo de espera do modelo e o trânsito pelo ChatGPT ficam fora da medição.

A confirmação local do perfil **Completo** também autoriza abrir páginas, navegar, clicar, preencher campos e rolar no navegador isolado enquanto a sessão estiver ativa. O navegador usa um perfil temporário sem os cookies do perfil pessoal. A pausa do controle bloqueia a interação do agente.

Para enviar teclas ou digitar, informe o `hwnd` da janela de destino no monitor autorizado. Se o cliente ainda usar um catálogo sem esse campo, chame `remotedesk_get_active_window` antes do teclado. O RemoteDesk usa a janela confirmada nessa sessão e confere novamente o foco e o processo antes de enviar as teclas. Depois de solicitar uma troca de foco, consulte a janela ativa de novo para enviar teclado sem `hwnd`.

`remotedesk_press_key` usa as teclas de operação do teclado numérico para `+`, `-`, `*` e `/` sem modificadores. Os demais caracteres usam o layout da janela de destino ou retornam `UNSUPPORTED_KEY` quando não têm tecla correspondente. Use `remotedesk_type` para texto Unicode. `eventSent` confirma o envio ao Windows, e o efeito no aplicativo pode ser verificado por captura.

Para até oito teclas consecutivas, use `remotedesk_press_keys` com o `hwnd` confirmado, o `intent` e um array `keys` na ordem desejada. O RemoteDesk verifica a janela, a autorização, o monitor e a atividade humana durante a sequência. Se houver interrupção, consulte `keysSent` e confira a tela antes de retomar.

Para reduzir as chamadas, informe a primeira tecla em `key` e até sete teclas adicionais em `then`. Exemplo de argumentos para uma Calculadora já em foco: `{"key":"Escape","then":["8","+","2","Enter"],"intent":"Calcular oito mais dois"}`. O MCP usa o mesmo HWND e processo para toda a sequência, verifica foco e autorização antes de cada tecla e interrompe a sequência ao detectar entrada física. Confirme o resultado com uma captura. O detector conta eventos locais sem ler os códigos das teclas ou as posições do cursor.

A ativação exige controle ativo no monitor selecionado. O app espera a restauração de uma janela minimizada e confirma o foco pelo HWND e pelo PID após tentativas limitadas. Se o Windows mantiver outra janela em primeiro plano, a ferramenta retorna `FOCUS_NOT_CONFIRMED` e o teclado só pode ser enviado após verificar novamente o destino.

Use o HWND da janela principal exibida no catálogo, inclusive quando `windowKind` for `applicationFrame`. Se a ativação for recusada, verifique o alvo com uma captura nova antes de usar um clique autorizado e confirme a janela ativa antes de digitar. `HUMAN_INPUT_DETECTED` indica que é preciso aguardar a pessoa no computador.

A sessão dura até 30 minutos. O código fica oculto por padrão e é exibido somente no RemoteDesk quando solicitado. O ChatGPT recebe o token OAuth diretamente pelo protocolo.

### Validação do piloto

1. Conecte pelo ChatGPT Web, autorize **Completo** e confirme os monitores no topo. Alterne entre dois monitores e valide que a captura acompanha o monitor em foco.
2. Na Calculadora, confirme a janela em foco, envie `Escape, 8, +, 2, Enter` em uma chamada e verifique o resultado por captura. Repita com entrada física local durante uma sequência para confirmar a interrupção.
3. Feche e reabra o RemoteDesk. Confira as escolhas salvas, a necessidade de autorização da nova sessão e os eventos preservados em **Histórico local e tempos de resposta**. Compare os tempos do diagnóstico com o intervalo observado no cliente.

### URL com domínio próprio

Para a rota do projeto na VPS com SSH reverso, execute o assistente com
`--ssh` e a conta dedicada previamente provisionada. Feche instâncias
anteriores pelo menu **Sair com segurança** do ícone na bandeja. Em PowerShell:

```powershell
$env:REMOTEDESK_PILOT_PUBLIC_HOST = 'mcp.reolicodeapi.com'
$env:REMOTEDESK_PILOT_SSH_TARGET = 'mcp-tunnel@<host-vps>'
$env:REMOTEDESK_PILOT_SSH_KEY = Join-Path $env:USERPROFILE '.ssh/id_ed25519_remotedesk_mcp_tunnel'
node scripts/windows/mcp-web-pilot.mjs --ssh "$env:LOCALAPPDATA\Domus RemoteDesk\domus-remotedesk.exe"
```

Depois que o RemoteDesk abrir, clique em **Ligar MCP**. Cadastre
`https://mcp.reolicodeapi.com/mcp` no ChatGPT Web com OAuth. O endereço é
estável e o diagnóstico fica disponível enquanto a sessão local estiver ativa.

O Quick Tunnel gera um nome temporário a cada execução. Para usar um endereço fixo, configure um [túnel nomeado da Cloudflare](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/) com o hostname de um domínio que você administra e o destino HTTP `http://127.0.0.1:40126`. Informe o hostname, sem protocolo ou caminho, em `REMOTEDESK_PILOT_PUBLIC_HOST` e injete o token do túnel em `REMOTEDESK_PILOT_TUNNEL_TOKEN` somente no ambiente do processo que executa o assistente. Não coloque o token em argumentos, arquivos versionados ou na configuração do ChatGPT. Cadastre a URL `https://<hostname>/mcp`. O endereço permanece o mesmo, mas será preciso autorizar novamente após reiniciar a sessão.

Em **Agentes**, clique em **Ligar MCP**. Sem configuração Web, o servidor atende em `127.0.0.1` e usa chave temporária. Abra **Opções → Clientes locais e exportação manual** para copiar a configuração. Esse modo funciona com clientes no mesmo Windows e não usa credenciais da OpenAI.

### URL HTTPS e OAuth para o ChatGPT Web

O RemoteDesk também pode servir o diagnóstico a partir do Windows usando um proxy HTTPS e um provedor OAuth da sua instalação. Configure uma vez antes de iniciar o aplicativo:

| Variável do processo | Valor esperado |
| --- | --- |
| `REMOTEDESK_MCP_PUBLIC_URL` | URL HTTPS estável do MCP, com caminho `/mcp` |
| `REMOTEDESK_MCP_PORT` | Porta local do proxy para o app. Padrão `40124` |
| `REMOTEDESK_MCP_ISSUER` | Identificador exato do emissor OAuth |
| `REMOTEDESK_MCP_INTROSPECTION_URL` | Endpoint HTTPS RFC 7662 na mesma origem do emissor |
| `REMOTEDESK_MCP_OAUTH_CLIENT_ID` e `REMOTEDESK_MCP_OAUTH_CLIENT_SECRET` | Credenciais do servidor de recursos para introspecção via Basic |
| `REMOTEDESK_MCP_OAUTH_SUBJECT` | Identificador `sub` do usuário autorizado a consultar este PC |

O proxy deve encaminhar apenas `/mcp` e `/.well-known/oauth-protected-resource/mcp` para o destino `http://127.0.0.1:40124` ou para a porta escolhida, reescrevendo o cabeçalho `Host` para o endereço e porta locais. Use um certificado público válido. A máquina precisa estar ligada e alcançável pelo proxy, por conexão direta ou por uma conexão de saída para a infraestrutura que você controla.

O provedor deve suportar autorização por código com PKCE e publicar a descoberta OAuth. Configure o escopo `remotedesk:diagnostics` e a audiência igual à URL pública do MCP. A resposta de introspecção deve informar `active`, `iss`, `sub`, `aud` e `scope`. O RemoteDesk exige todos esses valores. Com **Manter MCP ligado na bandeja** marcado, fechar a janela preserva a sessão em andamento.

Com essa configuração pronta, clique em **Ligar MCP** e **Opções → Copiar URL HTTPS**. Em ChatGPT Plugins, selecione **URL do servidor → OAuth**, cole a URL e autorize a conta. Consulte `remotedesk_status` para confirmar a conectividade externa. As ferramentas operacionais exigem autorização separada na aba Agentes. Consulte os [requisitos OAuth do ChatGPT](https://developers.openai.com/plugins/build/auth).

## Túnel da OpenAI

1. Crie ou selecione um **Secure MCP Tunnel** nas [configurações da OpenAI Platform](https://platform.openai.com/settings/organization/tunnels). Associe o túnel ao workspace do ChatGPT e obtenha uma chave de execução com permissão de uso. Consulte o [guia oficial do túnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) se precisar configurar as permissões.
2. Instale o [cliente oficial](https://github.com/openai/tunnel-client/releases) para Windows. O RemoteDesk procura `tunnel-client-runtime.exe` em `%LOCALAPPDATA%\Programs\OpenAI\tunnel-client` ou `tunnel-client.exe` no PATH. Em **Agentes → Opções → Túnel da OpenAI**, informe o ID e a chave de execução e clique em **Iniciar e abrir ChatGPT**. A chave é passada ao cliente em memória durante a execução.
3. O RemoteDesk copia o ID e abre **Plugins** no navegador padrão. No ChatGPT Web, clique em **Adicionar servidor MCP personalizado**, escolha **Túnel** e cole o ID que começa com `tunnel_`. Em **Autenticação**, selecione **Sem autenticação**. A autorização do túnel no workspace e a autenticação do trecho local já são tratadas pelo cliente.
4. Peça ao plugin para consultar o estado do RemoteDesk. O processo do túnel iniciado, por si só, não confirma a conexão. Valide pela chamada à ferramenta `remotedesk_status`.

O endereço `127.0.0.1` é o destino local do cliente do túnel dentro do Windows. A conexão do ChatGPT usa o ID fornecido pela OpenAI Platform. Fechar a janela do RemoteDesk, encerrar o servidor MCP ou expirar o pareamento encerra a conexão local.

**Execução manual.** Em **Clientes locais e exportação manual**, inicie o servidor local, copie a configuração privada e exporte o assistente `.ps1`. Na pasta escolhida, execute `.\parear-remotedesk.ps1` no PowerShell 7.2 ou mais recente. Informe o ID e a chave do túnel quando solicitado.

## VS Code

Com o servidor em execução, use **VS Code (.json)** e salve como `.vscode/mcp.json` em um workspace sem um arquivo existente. Para um workspace que já tenha a configuração, salve em outro local e mescle as entradas de `servers` e `inputs`. Ao conectar pelo cliente Local do VS Code, cole a chave temporária quando solicitada. O [cliente Copilot usa outro formato para credenciais](https://code.visualstudio.com/docs/agents/reference/mcp-configuration).

Os dois arquivos são exportados sem credenciais. **Agentes** aparece quando um cliente lista as ferramentas. O servidor disponibiliza `remotedesk_status`. A chave expira em 30 minutos ou ao encerrar o servidor. Ao reiniciar, exporte novamente o JSON do VS Code para obter a porta atual.
