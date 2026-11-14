# Evidência de desempenho no Windows

Este documento separa medições do aplicativo ocioso de métricas que só podem ser
obtidas numa sessão remota real. O baseline ocioso não prova captura ou controle; os
smokes de hardware posteriores provam somente componentes físicos locais. Nenhum
resultado desta página comprova latência, fluidez ou controle entre computadores.

## Baseline local do aplicativo instalado

Medição em 14/11/2026 no Windows 11 Pro `10.0.26300` (6 núcleos, 12 processadores
lógicos e 15,9 GiB de memória), com o NSIS `0.1.0` instalado por usuário. O cache do
WebView2 já existia. API, relay, captura e sessão remota permaneceram inativos.

Foram feitas três inicializações. O cronômetro começou imediatamente antes de criar
o processo e parou quando o processo Rust expôs um `MainWindowHandle` não nulo. Essa
marca **não comprova que todo o conteúdo visual já foi renderizado**. Após dois
segundos, a medição somou o processo `domus-remotedesk` e todos os descendentes
`msedgewebview2`; CPU ociosa foi amostrada por três segundos e normalizada pelos 12
processadores lógicos.

| Execução | Janela Win32 disponível | Processos | Working set somado | Memória privada somada | CPU ociosa normalizada |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1 | 188 ms | 7 | 323,46 MiB | 159,11 MiB | abaixo da resolução da amostra |
| 2 | 39 ms | 7 | 326,63 MiB | 157,84 MiB | abaixo da resolução da amostra |
| 3 | 40 ms | 7 | 332,11 MiB | 161,56 MiB | abaixo da resolução da amostra |
| Mediana | 40 ms | 7 | 326,63 MiB | 159,11 MiB | abaixo da resolução da amostra |

Somar working set pode contar páginas compartilhadas do WebView2 mais de uma vez;
memória privada é a referência mais comparável. A amostra curta não demonstra CPU
zero, apenas que o delta ficou abaixo da resolução observada. Cada processo foi
encerrado pelo sistema depois da medição, sem sessão ativa; isso não valida a ação
**Sair** da bandeja.

## Smoke local de captura física e codec

Em 14/11/2026, o teste opt-in
`captures_real_monitor_without_persisting_pixels_and_stops_after_revocation`
executou `NativeDevice::capture` neste host Windows sob a mesma barreira de lease
usada pelo worker nativo. Ele capturou um frame RGBA de 1920×1080 com 8.294.400
bytes, chamou o `bounded_frame` de produção e reconstruiu um JPEG 320×180 validado
pelo `FrameAssembler`, dentro do orçamento de até quatro fragmentos. A execução do
teste levou 0,90 s. Esse tempo inclui o harness, captura, redimensionamento, codec e
validação; **não é uma medição isolada de latência de captura**.

O teste conferiu dimensões e tamanho do buffer, não gravou ou exibiu a imagem,
zerou os pixels em memória e confirmou que uma nova captura era recusada depois de
parar a lease. Para não capturar telas de runners sem intenção explícita, ele fica
`ignored` na suíte normal e exige `--ignored` para executar.

Um segundo teste opt-in abriu um relay TLS local, completou prova mútua e cifra entre
dois clientes Rust, iniciou o mesmo worker com `NativeDevice` e decodificou no cliente
operador um JPEG físico 320×180. Ele terminou em 3,62 s, incluindo inicialização do
fixture e das duas pontas; esse valor também não representa latência de sessão.
Nenhuma entrada de mouse ou teclado foi enviada.

Um terceiro teste opt-in abriu o driver CONTROL e chamou o caminho de movimento do
mouse para a posição física que o cursor já ocupava. Ele exigiu lease CONTROL fresca,
monitor exato, foco externo estável, janela contida no monitor e alvo pertencente a
outro processo. A posição antes/depois foi idêntica e nenhuma ação de botão, rolagem
ou teclado foi enviada. É evidência da syscall protegida, não de controle remoto
observável.

Um quarto teste enviou o mesmo movimento no-op pelo cliente operador, prova mútua,
cifra e relay TLS local. O agente o decodificou, enfileirou no worker e um wrapper
contou a execução somente depois de `NativeDevice::input` retornar sucesso. O cursor
permaneceu idêntico. A execução levou 2,83 s incluindo fixture, duas pontas e driver;
não é uma medida de latência de entrada.

Um quinto teste abriu uma janela WinForms descartável, verificou que os pontos de
botão e texto pertenciam ao processo auxiliar, tornou essa janela o alvo em primeiro
plano e usou o `NativeDevice` real para clicar e digitar
`RemoteDesk-safe-physical-input`. O auxiliar confirmou ambos os efeitos e o cursor foi
restaurado à posição original. A execução explícita levou 0,95 s depois da compilação.
Ela não mede latência remota e não valida troca arbitrária de foco; a janela foi
ativada antes da entrada para preservar o vínculo de foco do driver.

Essa evidência comprova xcap, codec/assembler e os caminhos locais cifrados de frame e
movimento no-op, além de clique e digitação locais no binário de teste. O grant foi
construído internamente e os dois clientes rodaram na mesma máquina: não comprova
diálogo humano, aplicativo instalado, relay implantado, renderização na UI do
operador, entrada pelo canal remoto ou sessão entre computadores.

## Medição obrigatória no piloto físico

O painel **Relay TLS** expõe contadores agregados do host: quadros enfileirados,
quadros descartados por backpressure e KiB de payload enfileirados. Esses números
não armazenam pixels e não provam entrega ou renderização; compare-os com o FPS,
p95 e jank exibidos sobre o canvas do operador. Uma diferença crescente entre
envio e renderização deve reprovar o perfil usado, não ser escondida por média.

Em cada cenário de VIEW e CONTROL, registrar nas duas máquinas:

- horário do pedido, consentimento, canal cifrado e primeiro quadro físico visível;
- tempo até a primeira imagem e até o encerramento após perda de rede/revogação;
- quadros enfileirados/descartados no host, FPS/p95/jank no operador, fluidez
  percebida e resolução usada durante pelo menos 10 minutos;
- CPU e memória da árvore completa do aplicativo, incluindo WebView2;
- horário da última imagem e da última entrada observada após a revogação;
- topologia de rede, versões do Windows, monitores/DPI e hash do instalador.

Os limiares de aceite de latência, fluidez e consumo precisam ser definidos pelo
responsável pelo piloto antes da execução. Este repositório não inventa um SLA.
