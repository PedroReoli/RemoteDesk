# Tela e entrada nativas — integração experimental

O início do driver agora é fail-closed também para auditoria. Antes de iniciar IO,
o Rust persiste em um outbox local protegido por DPAPI o vínculo de origem, agente,
pedido e `sessionId`; depois registra `native:media_started` e interrompe o IO se a
API não confirmar. Ao encerrar o relay, tenta registrar `native:media_stopped` com
o mesmo vínculo idempotente e só então acrescenta a confirmação durável local.
Perda de rede ou encerramento abrupto deixa a intenção pendente. Antes de uma nova
conexão como agente, o desktop exige credencial válida, tenta reconciliar todos os
pendentes da mesma origem/dispositivo e bloqueia a conexão enquanto algum deles não
for confirmado. Corrupção ou armazenamento indisponível também bloqueiam novas
sessões, sem substituir a evidência existente. Exclusão deliberada dos dois arquivos
por código com acesso ao mesmo perfil não é detectável por este armazenamento local.
Em CONTROL, as mesmas transações gravam `native:input_enabled` no início e
`native:input_disabled` no fim. Isso delimita quando o driver aceitava entrada, sem
registrar conteúdo, teclas ou cliques. Os registros são atestados pelo agente e não
comprovam entrega de imagem ou execução de cada ação na outra ponta.

O outbox é append-only (`.pending` + `.ack`), limitado e cifrado no perfil do usuário
Windows; ele não é uma fila de mídia. A reconciliação depende de API disponível e de
uma identidade de agente ainda válida. Se a API já confirmou o início, o término
produz `native:media_stopped` (e `native:input_disabled` em CONTROL). Se não existe
início confirmado — inclusive quando a resposta ao início se perdeu antes de ser
aceita — a mesma reconciliação registra `native:media_aborted` e responde
`NOT_STARTED`, sem afirmar que houve mídia ou entrada. Estados parciais ou vínculos
divergentes continuam bloqueados para diagnóstico, sem descartar a evidência.
O pedido fica vinculado ao primeiro `sessionId`; uma nova tentativa usa novo pedido
e novo consentimento, não outro ciclo dentro da autorização anterior.

Revisão posterior de corrida, inatividade e prova de vida:
[NATIVE_INPUT_SAFETY.md](./NATIVE_INPUT_SAFETY.md). As restrições e riscos
residuais desse documento complementam as condições abaixo.

Implementação de 13/11/2026. Há um caminho dedicado de captura xcap, JPEG,
renderização no canvas e entrada Windows/Enigo ligado ao transporte cifrado.
Em 14/11/2026, um smoke test opt-in chamou o `NativeDevice` neste Windows e
capturou um monitor físico de 1920×1080 sob uma lease nativa; o buffer não foi
persistido e foi zerado depois da verificação. O mesmo teste executou o
`bounded_frame` usado pelo worker, reduziu/codificou a captura e reconstruiu um JPEG
320×180 validado pelo `FrameAssembler`, dentro do orçamento de até quatro fragmentos.
**Essa execução ocorreu no binário de teste, com grant interno de teste, e não no
aplicativo instalado nem após o diálogo humano.** Um segundo teste opt-in enviou
esse frame físico por dois clientes Rust, prova mútua, cifra e relay TLS local e o
decodificou na ponta operadora, sem entrada. A suíte automática de duas pontas ainda
usa pixels artificiais e um dispositivo de entrada de teste. Dois processos locais
não comprovam compartilhamento de tela nem controle entre computadores.
Um terceiro teste opt-in abriu o driver CONTROL e executou um movimento físico no-op
para a posição atual do cursor, passando pelas verificações de lease, monitor, foco,
janela externa e alvo. A posição permaneceu idêntica; nenhum clique, rolagem ou tecla
foi enviado. Isso comprova a syscall protegida, não controle remoto utilizável.
Um quarto teste enviou esse mesmo movimento no-op da ponta operadora por prova mútua,
cifra e relay TLS local até a fila do worker e o `NativeDevice` real. Um wrapper de
teste contou a operação somente depois de o driver retornar sucesso. A posição
continuou idêntica; dois processos locais ainda não equivalem a controle remoto entre
computadores.
Um quinto teste opt-in tornou uma janela WinForms descartável o alvo em primeiro
plano, confirmou que as coordenadas pertenciam ao processo auxiliar, clicou seu botão
e digitou `RemoteDesk-safe-physical-input` pelo `NativeDevice` real. O auxiliar
confirmou os dois efeitos e o teste restaurou o cursor. Isso prova entrada observável
local e confinada no binário de teste; não passou pelo relay, pelo aplicativo instalado
ou por consentimento humano real.

## Condições obrigatórias no processo nativo

1. Pedido aprovado e não expirado, identidade local atual e sem revogação
   persistente pendente. Uma nova execução não restaura consentimento.
2. Chave pública da outra ponta obtida por canal autenticado independente e
   fingerprint conferido no diálogo Windows. Assinatura mútua verificada
   localmente, nonce vinculado ao pedido e confirmação das chaves derivadas.
3. Revalidação periódica da identidade/consentimento e respostas frescas a
   desafios cifrados aleatórios. Sinalização comum não renova essa prova.
   O limite local é um segundo; silêncio, erro e autorização perdida encerram
   o caminho. A revogação no servidor depende da revalidação do relay e não é
   instantânea. TLS termina no relay; a mídia usa uma camada cifrada adicional.
4. No host, escolher um monitor e aceitar **outro diálogo nativo**, com API,
   pedido, operador, dispositivo, ação, fingerprint e geometria. O renderer
   fornece apenas os identificadores; não pode fornecer um aceite ou criar
   a capacidade de IO. A recusa é o padrão do diálogo.
5. A capacidade vincula origem, pedido, operador, dispositivo, escopo, geração
   da conexão, fingerprint e monitor. Cada operação exige essa capacidade viva;
   entrada exige CONTROL, inclusive ao receber a mensagem cifrada no host.

Não existe opção de ambiente para pular essas condições. Os comandos genéricos
antigos de captura e injeção continuam fora do IPC registrado e negam execução.
O novo `start_native_session` só inicia o worker após a confirmação acima.

## Fluxo disponível no código

- `native_commands.rs` revalida antes/depois do diálogo e recusa troca da conexão.
- `native_monitor.rs` resolve o ID exato do monitor, sem fallback, e verifica
  novamente sua geometria após o diálogo. Mudança durante a captura encerra IO.
- `native_lease.rs` mantém a autorização na memória do processo, com prazo e
  bloqueio irreversível para esta geração. A parada não espera um driver preso.
- `native_session.rs` serializa captura e entrada e mantém filas limitadas.
  Captura tenta 2 frames/s. Para caber no relay experimental, reduz a imagem a
  no máximo 320 pixels na borda maior (160/80 se necessário), JPEG qualidade 40,
  até quatro fragmentos de 2048 bytes. Descarta frames inteiros quando há fila;
  não promete vídeo fluido ou legibilidade de texto nesta resolução.
- `native_device.rs` usa xcap no monitor autorizado e Win32/Enigo para entrada.
  Mouse usa coordenadas físicas dentro desse monitor. Teclado exige janela em
  foco integralmente contida nele. Entrada no próprio processo RemoteDesk é
  recusada, inclusive para não responder a seus diálogos. Iniciar outra revisão
  de consentimento ou conferência de fingerprint fecha o canal anterior.
- `relay_wire.rs` autentica/cifra e aplica confirmação de chave e desafio/resposta.
  `relay_client.rs` só encaminha pixels completos e verificados à visualização
  aberta para o mesmo pedido e geração. Sequências são atribuídas no nativo;
  payloads reservados não podem ser enviados pela sinalização do renderer.
- `NativeSessionPanel.tsx` abre a tela após autorização do host, filtra eventos
  antigos e exige ativação explícita de entrada no operador. Tab permanece
  local; sair do canvas solicita liberação das teclas/botões.
- `NativeSessionIndicator.tsx` mostra estado e botão de encerramento no cabeçalho
  em todas as abas. O processo nativo mantém também um ícone de bandeja com
  tooltip de estado e ações para abrir a janela, encerrar canal/IO e sair somente
  após a limpeza do worker. O comportamento visual ainda precisa de validação no
  piloto físico; não há atalho global de teclado.

Fechar a janela, canal, revogar, perder autorização, expirar ou falhar bloqueia
novas operações, fecha o transporte e tenta liberar apenas teclas e botões
pressionados pelo worker. Falha de liberação aparece como erro; o Drop tenta
novamente. Não há reconexão automática nem restauração do grant.

O fechamento normal da janela espera até dois segundos pela limpeza do worker.
Se o driver não terminar, mantém a janela aberta e informa o problema; o canal
já está cancelado. Outra conexão/diálogo não pode iniciar enquanto esse worker
estiver ativo ou a limpeza tiver falhado. Encerrar o processo à força não garante
a liberação de entrada; confira o host antes de reiniciar o aplicativo.

Uma chamada síncrona ao sistema já iniciada pode terminar após a parada. Seu
resultado é descartado, e não se inicia outra operação autorizada. Não é possível
prometer interrupção forçada de um driver Windows travado, nem liberar teclas
instantaneamente nessa situação. Mudança de foco entre verificação e chamada de
entrada também exige validação prática; não há isolamento de desktop Windows.

## Evidência reproduzível e limites

```powershell
cargo test --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -- --test-threads=1
pnpm --filter @remotedesk/desktop test
pnpm --filter @remotedesk/desktop build
```

Os testes Rust usam DPAPI/arquivos e conexões TLS locais reais onde aplicável.
Nesta entrega passaram 108 testes Rust (94 unitários e 14 adversariais) e 98 testes
frontend. O monorepo também passou typecheck; build TypeScript/Vite é validado
separadamente. Os testes novos usam DPAPI/arquivos temporários reais para confirmar
persistência do outbox após reinício lógico, confirmação append-only e bloqueio em
corrupção. O teste TLS da ponte continua cobrindo a espera pela limpeza.
Há cinco testes de hardware marcados `ignored` por padrão para não fazer a CI capturar
a tela ou acionar entrada no runner. Eles foram executados explicitamente neste host
e passaram:

```powershell
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib captures_real_monitor_without_persisting_pixels_and_stops_after_revocation -- --ignored --nocapture --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib physical_frame_crosses_mutual_cipher_and_local_tls_without_input -- --ignored --nocapture --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib invokes_real_control_path_without_changing_cursor_position -- --ignored --nocapture --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib physical_noop_control_crosses_mutual_cipher_and_local_tls -- --ignored --nocapture --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib physical_click_and_keyboard_use_disposable_target_and_restore_cursor -- --ignored --nocapture --test-threads=1
```

Build/cache locais foram gerados; nenhum fixture de relay permaneceu em execução ao
final. A suíte completa não usa banco real.

O fixture importa o relay da API; banco, tokens e decisões humanas são fixtures.
O teste `native_worker_bridge_round_trips_pixels_and_input_over_cipher_then_cleans_up`
executa o mesmo worker com dispositivo de teste: gera pixels, recebe JPEG no
outro cliente Rust, devolve mouse cifrado, entrega-o ao dispositivo e confirma
limpeza após revogação. Não chama xcap ou Enigo nem confirma o diálogo Windows.

Há negativos para ausência/vínculo de consentimento, VIEW recebendo entrada,
prazo/revalidação, revogação durante IO bloqueado, driver com falha, replay,
adulteração, silêncio apesar de sinalização comum, perda abrupta do relay,
identidade/certificado errados, fila e payload limitados. O frontend usa IPC
simulado para renderização, geração antiga, teclado, perda e encerramento.

Antes de uso real faltam: validar o fluxo de captura no aplicativo Tauri instalado,
aceitar e recusar os diálogos manualmente, rolagem e arraste em alvo descartável,
entrada real no fluxo instalado e remoto sob consentimento, monitores com DPI/origens
diferentes, troca de foco e tela de bloqueio/UAC, falha de driver/liberação,
API/PostgreSQL e identidades provisionadas no fluxo desktop inteiro, dois computadores
e rede com perda/latência. Esta integração não estabelece prontidão de produção.

As coordenadas físicas e os limites DWM seguem a documentação Microsoft:
[SetPhysicalCursorPos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setphysicalcursorpos),
[GetPhysicalCursorPos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getphysicalcursorpos),
[GetWindowRect e limites DWM](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowrect).

Nenhuma alteração de API/banco, commit, push ou deploy integra esta entrega.
