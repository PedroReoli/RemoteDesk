# Revisão de usabilidade e preparação para produção

Data: 17/11/2026. Base: checkout com `b20b1b2` e `caef4e1`.

## Veredito e limites da revisão

O produto permite preparar um piloto acompanhado. Ainda exige conhecimento técnico
para provisionar contas/dispositivos e coordenar uma sessão. Não está aprovado para
produção. API saudável e relay acessível não demonstram acesso remoto utilizável.

Foram lidos o shell, login, catálogo, pedidos, pareamento, identidade, consentimento,
relay, captura local, painel de mídia, cliente HTTP e documentação operacional.
As sete áreas de navegação e a galeria separada foram inspecionadas na interface
web local, sem login real. Recursos Windows permaneceram bloqueados no navegador.
O Tauri de desenvolvimento compilou e iniciou; isso não equivale a uma revisão
completa do aplicativo instalado. Não houve captura física, entrada, provisionamento
de contas ou alteração da VPS nesta rodada.

## Melhorias entregues

- Design System removido do shell, dos imports e da navegação do aplicativo,
  inclusive em desenvolvimento. O menu Ops [8] abre site local em 1421; [1]
  continua sendo o aplicativo com Vite em 1420. Build público sem galeria confirmado.
- Primeiro acesso explica os papéis de quem presta e recebe suporte, com atalhos
  para identidade do operador e pareamento do computador atendido.
- API publicada preenchida por padrão; `VITE_API_URL` continua permitindo ambiente
  local explícito. Nenhuma credencial foi incorporada ao build.
- Texto do login usa linguagem de usuário e informa como obter ajuda de acesso.
- Sinais manuais do relay ficam em diagnóstico avançado recolhido.
- Troca de área move foco para o título, com foco visível e verificação no teste
  do fluxo. Não foi alterada a autorização nativa de captura ou entrada.

## Prioridades que ainda precisam de trabalho

### P0 — separar corretamente desenvolvimento e piloto instalado

Evidência: preflight HTTP real para `Origin: http://localhost:1420` recebeu
`Access-Control-Allow-Origin: http://tauri.localhost`. O Vite usa a primeira origem;
o aplicativo instalado usa a segunda. A resposta 204 não torna o login permitido
no navegador/WebView de desenvolvimento.

Ação: usar o instalador para testar contra a VPS atual. Para trabalhar em modo dev,
preparar API/banco isolados com a origem exata do Vite, ou revisar separadamente um
contrato de múltiplas origens explícitas. Não ampliar CORS sem revisão nem usar `*`.
Aceite: login real no ambiente escolhido, erro compreensível quando a origem diverge
e testes de rejeição de origem não autorizada. Ver `README.md` e plugins da API.

### P1 — transformar a preparação em um fluxo guiado por papel

Evidência: `App.tsx`, `AgentPairing.tsx` e `OperatorIdentity.tsx`. O novo cartão
orienta, mas as sete áreas continuam no mesmo nível. Operador e host precisam
descobrir a ordem e repetir informações.

Ação: próximo incremento deve oferecer duas jornadas: prestar suporte e receber
suporte, com passos e pré-requisitos visíveis. Reaproveitar a origem e o ID da conta
confirmados; manter chaves privadas e tokens fora do frontend persistente.
Aceite: uma pessoa sem leitura do código identifica o próximo passo em cada estado,
e nenhum passo visual substitui confirmação humana ou validação nativa.

### P1 — provisionamento administrativo fora do aplicativo

Evidência: `packages/api/AUTH_BOOTSTRAP.md` exige script para operador;
`docs/PILOTO-WINDOWS.md` exige cadastro, concessão e convite via API administrativa.
Não há interface desktop correspondente para preparar todo esse ciclo.

Ação: definir uma área administrativa ou ferramenta guiada com papéis e permissões
explícitos. Até lá, um administrador deve preparar o piloto com o procedimento atual.
Aceite: criar conta de teste, cadastrar host, conceder VIEW e emitir convite sem
editar banco manualmente; conta sem concessão não acessa dispositivos.

### P1 — preservar o contexto do pedido durante a navegação

Evidência: `navigate()` em `App.tsx` limpa `selected`; `OperatorSessionRequest`
mantém o pedido no estado do componente. Sair da área desmonta o painel; o pedido
pode continuar na API sem seu acompanhamento continuar visível na interface.

Ação: manter o contexto no shell ou recuperar pedidos próprios ativos da API,
sem restaurar consentimento após reinício. Exibir voltar ao pedido e revogar.
Aceite: solicitar, trocar de área, voltar e acompanhar o mesmo pedido; impedir
duplicação acidental e mostrar corretamente recusa, revogação e vencimento.

### P1 — acompanhar decisões sem exigir atualização manual constante

Evidência: `OperatorSessionRequest.tsx` usa Atualizar decisão; `HostConsent.tsx`
usa Consultar pedidos na API. O relógio local já bloqueia pedido expirado.

Ação: consulta periódica limitada e cancelável, sinal de atualização/erro e
notificação acessível de novo pedido. Não tornar erros de rede aprovação implícita.
Aceite: decisão aparece com latência medida, sem duplicar pedido, sem polling
concorrente e com bloqueio preservado após expiração/perda de rede.

### P1 — reduzir campos técnicos de identidade e conexão

Evidência: `OperatorIdentity.tsx` expõe versão de chave e ID da conta;
`RelayPanel.tsx` exige papel, pedido, porta e chave SPKI DER base64url.

Ação: preencher dados confirmados e explicar comparação de identidade em linguagem
clara; colocar parâmetros de infraestrutura em configuração avançada. A comparação
por canal independente e o diálogo Windows continuam obrigatórios.
Aceite: usuário conecta a um pedido aprovado sem adivinhar versão, copiar JWT ou
escolher uma chave de origem não conferida.

### P1 — retirar captura indisponível do caminho principal

Evidência: `LocalPreview.tsx` mantém Iniciar captura local incondicionalmente
desabilitado e usa o visualizador com texto de transmissão remota. Não é uma
função pronta para o usuário final, mesmo no aplicativo nativo.

Ação: mover para Ferramentas de diagnóstico ou explicar a indisponibilidade antes
dos controles. Não habilitar o botão para aparentar prontidão.
Aceite: o usuário distingue diagnóstico local de compartilhamento remoto e não
recebe uma tarefa impossível de concluir na navegação principal.

### P1 — dar significado confiável ao estado Online

Evidência: catálogo usa `device.isOnline`; `devices.ts` marca true no heartbeat e
armazena `lastSeenAt`. Na busca desta rodada não foi encontrada expiração de presença
nem envio periódico de heartbeat pelo desktop. Ausência de busca não prova execução.

Ação: revisar a implementação ponta a ponta, definir prazo de presença e mostrar
último contato. Não usar esse badge como garantia de sessão possível.
Aceite: desligar o host/rede altera presença dentro do prazo definido e medido;
retorno não restaura sessão antiga nem consentimento.

### P1 — tornar sessão, conta e encerramento mais claros

Evidência: logout está nas áreas Dispositivos/Auditoria; o indicador nativo oferece
parada, mas Fechar canal, Encerrar sessão e Revogar pedido são ações distintas.

Ação: mostrar conta e validade globalmente; explicar alcance de cada encerramento,
mantendo parada local destacada. Separar operador autenticado de sessão remota ativa.
Aceite: pessoa identifica se a tela está compartilhada e consegue parar em qualquer
área; imagem/entrada param e falhas de confirmação são anunciadas sem sucesso falso.

### P2 — tornar erros e auditoria acionáveis

Evidência: `apiClient.ts` tem mensagens HTTP genéricas; `App.tsx` mostra ações de
auditoria como `session_request:...` e pede ID manual.

Ação: diferenciar rede, prazo, autenticação e permissão; orientar nova tentativa
segura e exibir correlação sanitizada. Traduzir eventos e abrir histórico a partir
do pedido selecionado. Não registrar corpo de resposta, token ou tela.
Aceite: erro orienta uma ação útil; histórico explica quem pediu/aprovou/encerrou
sem exigir interpretar enums e sem confundir evento com prova de entrega de mídia.

### P2 — validar acessibilidade e janelas pequenas com pessoas

Evidência: tokens, labels, foco e movimento reduzido existem; testes automatizados
não substituem leitor de tela, alto contraste e DPI do Windows. O onboarding também
acrescenta altura antes do login e deve ser reavaliado em 860×580.

Ação: ensaiar teclado, Narrator, zoom/DPI, monitor secundário e resolução pequena;
considerar recolher a ajuda após o primeiro uso, sem esconder bloqueios de segurança.
Aceite: controles alcançáveis, sem corte horizontal, foco visível e retorno claro
após diálogo nativo; parar a sessão permanece fácil de encontrar.

## Ordem de execução sugerida

1. Fechar a escolha de ambiente e o acesso de teste (P0).
2. Preservar pedido e unificar jornada por papel.
3. Simplificar pareamento/conexão e atualizar decisões automaticamente.
4. Tratar presença, encerramento, erros e auditoria.
5. Validar os cenários com pessoas, depois assinar e fechar os critérios operacionais.

O roteiro executável e as condições para avançar estão em
`ROTEIRO-TESTES-APLICACAO.md`. A aprovação remota continua dependente de
`PILOTO-WINDOWS.md`, revisão do candidato, backup/restauração, assinatura e decisões
de dados/retenção. Esta revisão não substitui auditoria de segurança integral.

## Evidência local desta rodada

Aprovados: 87 testes frontend, typecheck, build, lint, gate de bundle sem galeria,
capability/CSP, versões, limite de linhas e cinco testes operacionais. Rust:
100 testes unitários e 14 adversariais aprovados; cinco físicos ignorados.
O comando adversarial foi repetido após encerrar o app debug que bloqueava a
substituição do executável no Windows; a repetição concluiu sem falhas.

NSIS de teste reconstruído, `NotSigned`, SHA-256
`B24CA01FB6972BB62C172C3235465368EA723203E1D69364D393031BF6A4EC3F`.
Não instalado nesta rodada. Nenhuma CI remota do candidato foi consultada ou
disparada. Resultado global: parcial, com os cenários remotos ainda não executados.
