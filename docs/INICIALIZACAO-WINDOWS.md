# Inicialização da janela — diagnóstico de 18/11/2026

## Abertura e interação na 0.1.49

O WebView usa fundo escuro desde a criação da janela. O bundle principal começa
a carregar em paralelo com a proteção e as telas secundárias carregam ao serem
abertas. O evento `remotedesk-startup-status` solicita uma nova consulta ao
estado nativo. O polling de 500 ms continua como fallback. Só a resposta do
estado nativo libera o aplicativo.

A leitura do histórico diagnóstico do MCP roda no worker de persistência.
Na versão 0.1.49, `main-view-painted` era o horário em que o processo nativo
recebia o IPC. O valor incluía o tempo até o processamento desse IPC. O
marcador `main-view-paint-reported` separa a recepção nativa (`elapsed_ms`)
da montagem e da pintura observadas no WebView (`webview_commit_ms` e
`webview_paint_ms`, desde o início da navegação). Compare durações dentro
do mesmo relógio.

A leitura de **Iniciar junto com o Windows** ocorre ao abrir
**Configurações → Atendimento e inicialização**. Ela consulta o Registro
diretamente em um worker. A versão anterior executava e aguardava `reg.exe`
em um comando síncrono assim que a tela principal montava. Esse caminho
podia bloquear o processamento de mensagens da janela, embora o ensaio de
6,8 segundos não tenha registrado a duração individual desse comando.

## O que foi confirmado no código

Na versão instalada do Tauri, `tauri-2.12.5/src/app.rs::setup` cria as janelas
configuradas antes de chamar o setup definido pela aplicação. Portanto, HWND
ausente não comprova deadlock no `block_on` do nosso setup. Não houve reprodução
visual nesta rodada, conforme a preferência do usuário. A causa exata do processo
relatado permanece sem confirmação de execução ou stack de threads.

Foram corrigidos riscos reais de inicialização e diagnóstico:

- Leitura de revogações e auditoria saiu do setup síncrono para um worker bloqueante.
  O loop da interface não espera disco/DPAPI ou o mutex de restauração de registros.
- Um gate de startup impede comandos de identidade, aprovação, conexão, mídia,
  entrada e atualização antes de ambos os armazenamentos estarem prontos.
  Falha ou panic bloqueiam o gate; ele não pode passar de bloqueado para pronto.
- O frontend aguarda esse gate, sem montar controles ou restaurar identidade antes
  da confirmação. Inicialização lenta ou bloqueada fica visível e nunca vira sucesso.
- Foram removidos os toggles de always-on-top e a configuração duplicada do perfil
  WebView2 no main; o isolamento de desenvolvimento continua no entrypoint da lib.
- O launcher não usa taskkill, não encerra o dono da porta e não apaga EBWebView.
  Compilado usa perfil preview distinto de dev/instalado e mantém stderr acessível.
  Binário debug não é mais aberto sem Vite como fallback do release.
- PID/spawn não é anunciado como janela visível. Erros de spawn/saída são reportados.

## Como localizar a etapa sem apagar dados

Execute `npm run ops` → [1] → [1] quando for fazer a verificação manual.
O launcher não executa limpeza. Se a porta 1420 estiver em uso, identifique e encerre
a instância original normalmente; não finalize processos indiscriminadamente.

Os marcadores `[startup]` registram `elapsed_ms` desde o primeiro estágio nativo.
Eles não incluem caminhos, tokens, argumentos IPC, identidades ou conteúdo de tela.
A ordem do carregamento de página pode variar. No WebView, os marcadores
`remotedesk:frontend-start` e `remotedesk:protection-ready` medem o carregamento
frontend e a liberação da proteção local. As duas origens de tempo são independentes.

- `process-entered`: a lib foi chamada.
- `building-runtime`: estado básico criado; o runtime e a criação do WebView vêm a seguir.
- `window-created-setup-entered`: a criação automática da janela retornou e nosso
  setup começou. Esse marco não é prova de que a janela foi vista pelo usuário.
- `tray-ready`: instalação da bandeja retornou.
- `setup-returned`: o setup devolveu o controle; armazenamento foi despachado ao worker.
- `loading-revocations` e `loading-audit`: leitura dos arquivos protegidos em andamento.
- `protection-ready`: ambos os armazenamentos foram inicializados; comandos podem seguir.
- `protection-blocked`: falha da proteção local; não apagar arquivos para contornar.
- `page-load`: callback de navegação do WebView; não comprova renderização do React.

Se parar em `building-runtime`, investigar WebView2/runtime antes do nosso setup.
Se parar na entrada do setup, investigar a bandeja. Se a proteção ficar pendente,
examinar armazenamento/DPAPI. Se houver proteção pronta sem página, conferir Vite,
navegação e WebView. Para concluir qual caso ocorre neste Windows, é necessário
executar o candidato e obter o último marcador; análise estática não substitui isso.

## Verificação realizada

Testes Node com spawn simulado, componentes em Happy DOM, testes de readiness/IPC
em Rust, typecheck, build e gates de segurança. Sem Playwright, abertura, instalação,
limpeza de perfis ou execução dos cenários físicos ignored. Os arquivos `err.txt`/`out.txt`
preexistentes foram preservados e não fazem parte dos commits.

Build/NSIS e testes locais não são evidência de que a janela invisível foi resolvida
neste computador. O candidato permite verificar a etapa sem mascarar falhas.

Resultados: 95 frontend, 108 unitários Rust, 14 adversariais e oito Ops aprovados;
cinco físicos ignorados. NSIS gerado, NotSigned, não instalado/executado, SHA-256
`D5660264B8D1B5C73F80FD32A20D2884A7E692011580BD5125A439AD352CEA70`.
