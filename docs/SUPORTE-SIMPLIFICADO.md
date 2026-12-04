# Jornada por código — candidato de 17/11/2026

## O que mudou

O ponto de entrada é `src/SupportApp.tsx`. Abra **Conexão** na barra lateral e
escolha **Receber suporte** ou **Prestar suporte**. Os pedidos recebidos e os
convites ficam dentro de Receber. Os computadores autorizados ficam dentro de
Prestar depois do login. O modo prestador é uma preferência local. A conta e as
permissões continuam sendo conferidas no servidor. Tokens e códigos ficam fora
do localStorage.

O shell anterior permanece como ferramenta de compatibilidade, carregada somente
por escolha explícita em Configurações, no modo prestador. Design System continua
sendo um site independente no item [8] do Ops.

## Receber suporte

1. Abra o candidato novo e selecione Código de uso único, preferencialmente VIEW.
2. Gere o código e copie o link do convite avulso ou o código. Envie por canal
   privado. O Windows prepara uma chave DPAPI,
   faz a prova de posse na API e autentica o host sem conta pessoal.
3. O prestador autenticado usa o código uma vez. O host consulta pedidos a cada
   2,5 segundos e atualiza o histórico de convites em uma consulta separada.
4. Revise no diálogo Windows o prestador, fingerprint, escopo e validade.
   Compare a identidade por canal independente. Recusar não inicia mídia.
5. Se aprovado, conecte o atendimento. O compartilhamento só começa após outro
   diálogo Windows para o monitor. O botão Encerrar permanece disponível.

Os códigos têm 86 caracteres porque incorporam uma chave pública e um segredo
aleatório de 128 bits. Use copiar/colar; não são senhas curtas de seis dígitos.
O servidor conserva somente o hash do código, nunca seu segredo em claro.

A identidade dessa jornada usa a subpasta `agent-identity/support-host`, separada
das identidades previamente pareadas. As chaves antigas não são apagadas ou
substituídas. Ao reabrir, uma identidade existente pode ser autenticada novamente
para receber novos pedidos; consentimento, lease e compartilhamento não são restaurados.

## Prestar suporte

1. Abra **Conexão → Prestar suporte**.
2. Entre com conta ADMIN/OPERATOR ativa. O host atendido continua sem conta.
3. No primeiro uso, a chave de operador é registrada com prova de posse e confirmação
   da senha. Uma identidade diferente em outro Windows exige revisão explícita na
   área avançada; não há rotação automática para aparentar sucesso.
4. Cole o link ou o código em **Prestar suporte**, solicite atendimento e aguarde
   a decisão, atualizada a cada três segundos. A navegação preserva o pedido. Código de outro atendimento não deve
   ser enviado enquanto houver um pedido ativo.
5. A pessoa atendida aprova. Só então aparece a ação para conectar, com confirmação
   de identidade nativa e verificação da chave incorporada ao código.
6. Escolha **Abrir tela autorizada pelo host** depois que a pessoa atendida liberar
   o monitor no Windows. O rótulo **Canal cifrado confirmado** indica a conexão
   protegida. O compartilhamento depende da autorização do monitor.

O link usa o servidor configurado no desktop e leva o código no fragmento da URL.
A página oferece **Abrir no RemoteDesk** para o app Windows instalado. Também é
possível colar o endereço completo no app. A abertura só prepara a revisão.
O pedido é enviado após a ação **Solicitar atendimento** no desktop.

No host, **Pausar mouse e teclado** bloqueia novos comandos e libera teclas e
botões pendentes. A imagem segue ativa. Para conceder controle novamente, inicie
outro atendimento e repita a aprovação. A pausa não altera o prazo da sessão.

Use **Copiar diagnóstico** na falha de conexão ou em **Configurações**. A cópia
voluntária inclui a versão e até 300 eventos recentes da execução. Se houver um
pedido associado, o app exibe seu ID e o inclui na cópia. A trilha central
continua registrando pedidos, decisões e o ciclo de vida do canal.

Um administrador ativo pode consultar a linha do tempo daquele pedido em
`GET /api/v1/admin/diagnostics/requests/{id}` com o token da própria conta.
A resposta é limitada a 100 eventos, sem payloads ou identidades dos atores,
e a consulta gera um evento `diagnostics:read` na auditoria. Falhas anteriores
à criação do pedido podem ter somente diagnóstico local.

Para medir instalação rápida, cronometre separadamente download, instalação
e primeira abertura até **Receber suporte**. Use o mesmo candidato assinado em
um Windows com WebView2 e em um Windows que precise instalar esse componente.
Para o técnico, meça também o tempo até a revisão de um link com o app fechado
e aberto. Dez segundos é a meta de produto, sujeita a essas medições.

O tráfego principal passa por comandos nativos com operações HTTP enumeradas e
destinos fixos relativos à origem configurada. TLS, hostname e redirects são
verificados; isso não é um proxy HTTP genérico disponível para a página.
A credencial de prestador fica em memória e é removida no logout, vencimento,
mudança de servidor ou desligamento do modo. Respostas de login atrasadas são
descartadas após a troca de contexto. Erro ao fechar o canal não conserva o JWT.

## Autorização recorrente

O convite recorrente também expira em dez minutos se não for usado e aprovado.
O primeiro resgate liga o convite à conta/chave autenticada. Somente a aprovação
no diálogo Windows o torna durável, com aviso explícito. Depois disso o prestador
usa Computadores autorizados para criar NOVO pedido, sempre pendente de aprovação.

Esse vínculo não tem prazo final, pode ser revogado pelas duas pontas e não é um
token vitalício que qualquer pessoa pode reutilizar. Mudança de chave do prestador
invalida o vínculo. A chave do host continua fixada localmente em arquivo DPAPI;
uma substituição pela API é rejeitada. Não há acesso sem alguém presente no host.

## Limites preservados

- Pedidos têm até dois minutos. A credencial de agente tem até dois minutos;
  pedido/credencial/lease continuam limitando a conexão. Autorizar recorrência
  não transforma uma sessão de piloto em sessão ilimitada.
- A conferência de identidade e autorização humana por monitor continuam nativas.
  Aprovação visual, mocks e HTTP 200 não autorizam entrada.
- Não foi feito teste visual, instalação ou sessão física entre computadores nesta
  rodada, por solicitação do usuário. Não foi aberto aplicativo nem usado Playwright.
- API publicada, assinatura de release, CI do candidato e desempenho remoto são
  evidências distintas. O instalador local de teste permanece sem assinatura.

## Publicação revisável, ainda não executada no serviço principal

A migration `20261117000000_support_codes` foi executada somente no banco isolado.
Ela adiciona SupportCode, vínculo no pedido e flag selfManaged; permite empresa
nula em host autocadastrado. Não remove nem reassocia registros anteriores.

Antes de publicar:

1. Confirmar destino e autorização expressa de deploy/migration.
2. Fazer backup externo ao Git e verificar restauração em banco novo autorizado.
3. Construir o alvo de manutenção e o runtime do mesmo commit.
4. Aplicar a migration revisada; conferir schema e histórico de migrations.
5. Atualizar a API preservando TLS, allowlist do relay e segredos do ambiente.
6. Conferir readiness, OpenAPI e uma rodada por código com dados de teste.

Não aplicar rollback destrutivo. Um downgrade de API exige revisão porque os novos
hosts podem ter empresa nula. O banco principal não foi alterado por esta rodada;
o candidato novo precisa da API atualizada antes de gerar códigos nesse ambiente.

## Validação sem interface gráfica

- Frontend: testes em Happy DOM para modo padrão, geração pelo IPC sem senha,
  aviso recorrente, navegação com pedido preservado, decisão periódica, logout
  com falha de fechamento e descarte de login atrasado.
- API: prova de host, chave incorporada ao código, corrida de resgate com um
  vencedor, uso único, expiração, isolamento de contas, escopo, falta de grants,
  aprovação, vínculo recorrente, revogação e rollback de auditoria em PostgreSQL real.
- Rust: testes de protocolo, persistência DPAPI, pins por origem/conta,
  rejeição de chave alterada e suites de segurança preexistentes. Testes físicos
  `ignored` não foram executados.

Os testes PostgreSQL usam banco descartável separado do serviço publicado. Rodá-los
por túnel com alta latência produziu timeouts; a suite completa passou perto do
banco isolado, inclusive com execução paralela padrão. Isso não é CI remota do GitHub.

Resultados: 91 testes frontend, 71 API, nove database, 14 shared, cinco Ops,
103 unitários Rust e 14 adversariais aprovados. Cinco físicos ignorados. Adversariais
usaram release para preservar o executável debug existente em uso. Também passaram
typecheck/build, lint, rustfmt/Clippy, gates de segurança/bundle/versão/linhas/notices,
deploy mínimo da API e verificação de ausência de drift no banco isolado.

Instalador de teste reconstruído, `NotSigned`, SHA-256
`E7FF8DAC137ADF964535D28119B75346440B8BA9610D834CD8696533513DF471`.
Não foi instalado ou executado. Os três incrementos de código estão nos commits
`9453863`, `e3553d6` e `4966333`.
