# Entrada nativa: mitigação de corrida e cancelamento

Revisão posterior à integração nativa. Escopo apenas desktop; alterações anteriores do
SecurityGuard preservadas. Em 14/11/2026, testes opt-in executaram captura física e
um movimento de cursor no-op neste host, inclusive por cifra e relay TLS local. Outro
teste clicou e digitou pelo driver real somente numa janela descartável, após verificar
o processo-alvo, e restaurou o cursor. Não houve diálogo humano, fluxo de entrada pelo
aplicativo instalado ou dois computadores.

## Correções

- `Permit::step` confere autorização antes da verificação de alvo, novamente
  imediatamente antes da chamada de entrada e depois dela. Uma revogação
  durante a enumeração de monitores/janelas impede a chamada. Uma revogação
  dentro da chamada já iniciada impede as chamadas seguintes, sem desfazer
  retroativamente o efeito que o Windows recebeu.
- Cada chamada Enigo (tecla, caractere, botão e eixo de rolagem) passa por essa
  fronteira. Monitor e foco são reconferidos. HWND e PID da janela em foco
  permanecem vinculados durante o evento e enquanto houver entrada pressionada.
  Mudança de foco encerra o fluxo; não transfere modificadores para outra janela.
  Isso pode interromper cliques que troquem de janela e atalhos que mudem foco:
  é uma restrição deliberada do controle experimental.
- Preservada a conferência do cursor físico/alvo antes de cliques e rolagem,
  rejeitando cursor deslocado e processo próprio/desconhecido. O monitor é
  resolvido pelo ID exato, sem fallback. Entrada no RemoteDesk continua negada.
- Uma prova de vida ou verificação local que vença **não pode ser renovada**
  para ressuscitar a mesma conexão: o bloqueio fica travado. Exige nova conexão
  e novo consentimento. Isso também vale se a pausa ocorrer antes que o worker
  perceba o vencimento; um pong atrasado não esconde esse intervalo.
- O worker não inicia captura enquanto houver teclas/botões injetados
  pressionados. Sem novos eventos de entrada por 250 ms, tenta liberá-los no
  próximo ciclo (espera da fila: 25 ms). Esse limite conservador restringe
  pressionamentos/arrastes longos; não garante prazo de tempo real do Windows.
- Revogação ou perda do canal invalida a capacidade antes de executar outra
  entrada enfileirada. A limpeza libera somente entradas rastreadas pelo
  worker, inclusive após erro. Falha de limpeza mantém o bloqueio de reconexão
  e o fechamento protegido já existentes.

## Limites que permanecem

`SendInput` insere eventos no fluxo de entrada; não recebe o vínculo de pedido,
monitor ou uma autorização transacional da aplicação. A documentação também
descreve restrições UIPI e interferência de teclas já pressionadas:
[Microsoft — SendInput](https://learn.microsoft.com/en-us/windows/win32/api/winuser/nf-winuser-sendinput).

Como consequência da separação dessas chamadas, ainda existe uma janela entre a
última leitura de foco/alvo/autorização e a entrada efetiva. Uma janela pode
mudar nesse intervalo. A mitigação reduz trabalho nessa janela e interrompe a
sequência quando observa mudança; não torna checagem e injeção atômicas.
Uma chamada de driver em andamento pode terminar depois do cancelamento ou
ficar presa, atrasando a liberação. Não usamos BlockInput, hooks globais, mudança
de privilégio ou encerramento forçado de threads para esconder esse limite.

A revogação do servidor também não é instantânea. O relay revalida por mensagem
e no monitor periódico, mas uma revogação pode acontecer depois da checagem e
antes da entrega. O cliente não conhece uma alteração que ainda não lhe foi
comunicada. Desafio/pong fresco autentica presença da outra ponta; sozinho não
comprova que a concessão segue válida no banco. A confirmação de permissão ainda
depende da API/relay. Não há SLA global de um segundo para revogação: o limite
local de frescor é um segundo, o monitor do relay é de até um segundo com
timeout de dois segundos, e agendamento/latência/chamadas nativas podem atrasar
o fechamento. Reduzir timers não elimina essa corrida distribuída.

Não há garantia de isolamento de uma janela Windows ou de interrupção física
instantânea. Esses limites impedem declarar controle pronto para produção a
partir dos testes automatizados. Devem ser observados no app instalado com foco,
DPI, arraste, teclas pressionadas, revogação, perda de rede e falhas reais.

## Testes relevantes

- `action_boundary_rejects_revocation_during_preflight_and_stops_compound_input`:
  nenhuma chamada se a revogação ocorre na verificação; somente a chamada já
  iniciada pode produzir efeito, sem executar os demais elementos da sequência.
- `expired_liveness_cannot_be_revived_by_late_pong_or_guard`: vencimento fica
  travado nas duas ordens de chegada de pong/verificação local.
- `native_session_idle_input_releases_without_capture_and_revocation_discards_queue`:
  dispositivo artificial verifica ausência de captura enquanto pressionado,
  liberação por inatividade e descarte do segundo evento já enfileirado ao revogar.
- Casos TLS existentes exercitam perda de rede, silêncio apesar de sinalização,
  replay, adulteração e revogação com dois clientes Rust e o relay real local.
  Banco/credenciais continuam fixtures. Cinco testes `ignored` por padrão exercitam
  xcap físico, codec, frame cifrado, movimento no-op e clique/digitação confinados a
  uma janela descartável com o `NativeDevice` real; não comprovam operação entre
  computadores nem entrada no fluxo remoto instalado.

```powershell
cargo test --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -- --test-threads=1
cargo check --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml
```

Sem alteração de API/banco, commit, push ou deploy. Testes geram build/cache.

Resultado atual da suíte normal da biblioteca: 94 testes aprovados e cinco testes de
hardware ignorados por padrão. Os cinco foram executados individualmente neste host e
passaram. Isso inclui rede TLS local e operações físicas limitadas, sem substituir o
aceite instalado entre máquinas.
