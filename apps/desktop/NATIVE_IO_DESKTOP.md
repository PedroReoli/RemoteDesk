# Tela e entrada nativas — integração experimental

Revisão posterior de corrida, inatividade e prova de vida:
[NATIVE_INPUT_SAFETY.md](./NATIVE_INPUT_SAFETY.md). As restrições e riscos
residuais desse documento complementam as condições abaixo.

Implementação de 13/11/2026. Há um caminho dedicado de captura xcap, JPEG,
renderização no canvas e entrada Windows/Enigo ligado ao transporte cifrado.
**A execução física ainda não foi validada no aplicativo instalado.** Os testes
de duas pontas usam pixels artificiais e um dispositivo de entrada de teste.
Não comprovam compartilhamento de tela real nem controle entre computadores.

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
  em todas as abas. Não há indicador de bandeja ou atalho global validado.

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
Nesta entrega passaram a suíte de 85 testes Rust, 81 testes frontend e build
TypeScript/Vite. Após o ajuste final de fechamento/liberação, passaram os três
testes afetados de `native_session` e `cargo check`; o teste TLS da ponte também
foi reexecutado com sucesso após a implementação de espera pela limpeza.
Nenhum teste foi suspenso. Build/cache locais foram gerados; nenhum fixture de
relay permaneceu em execução ao final. A suíte completa não usa banco real.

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

Antes de uso real faltam: build/instalação Tauri, aceitar e recusar os diálogos
manualmente, captura/teclas/mouse reais, monitores com DPI/origens diferentes,
troca de foco e tela de bloqueio/UAC, falha de driver/liberação, API/PostgreSQL
e identidades provisionadas no fluxo desktop inteiro, dois computadores e rede
com perda/latência. Esta integração não estabelece prontidão de produção.

As coordenadas físicas e os limites DWM seguem a documentação Microsoft:
[SetPhysicalCursorPos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-setphysicalcursorpos),
[GetPhysicalCursorPos](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getphysicalcursorpos),
[GetWindowRect e limites DWM](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-getwindowrect).

Nenhuma alteração de API/banco, commit, push ou deploy integra esta entrega.
