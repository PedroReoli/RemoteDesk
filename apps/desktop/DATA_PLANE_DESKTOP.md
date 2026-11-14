# Preparação do plano de dados desktop

Documento histórico da preparação dos codecs. Para o caminho atual com monitor
consentido, entrada e renderização, leia [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md).
Os bloqueios globais citados abaixo pertencem aos adaptadores antigos; a nova ponte
é separada e não dispensa suas condições nativas. Operação física não validada.

Atualização: transporte cifrado e codecs foram conectados no processo nativo.
Detalhes atuais em [ENCRYPTED_TRANSPORT_DESKTOP.md](./ENCRYPTED_TRANSPORT_DESKTOP.md).
As seções abaixo registram a preparação anterior; captura, entrada e saída de
pixels ao renderer continuam bloqueadas.

Estado histórico desta etapa: **offline, sem captura remota, transmissão de tela
ou execução de entrada**. Esse bloqueio foi superado pela ponte dedicada descrita
em [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md), mas a execução física instalada
continua sem validação. Não existe opção de ambiente, checkbox ou comando IPC que
ignore consentimento, prova mútua ou as revalidações da ponte atual.

Atualização: o handshake nativo experimental e a prova remota independente foram
integrados conforme [MUTUAL_HANDSHAKE_DESKTOP.md](./MUTUAL_HANDSHAKE_DESKTOP.md),
incluindo dois clientes Rust simultâneos em TLS local. Na etapa registrada por este
documento ainda não havia pacotes cifrados nem mídia E2E integrada; a ponte atual
adicionou esses contratos depois. A seção histórica abaixo registra o estado anterior.

## Implementado

- `session_frames.rs` adapta pixels RGBA fornecidos pelo chamador ao encoder JPEG
  existente e ao contrato de fragmentos de `packages/api/SESSION_DATA_PLANE.md`.
  Não lê monitor. Na ponte cifrada nativa, cada fragmento tem até 16 KiB, até 256 partes e sequência
  consecutiva. O receptor mantém um único frame, rejeita mistura de metadados,
  repetição, lacunas e JPEG inválido, e só produz `FramePayload` após decodificação
  completa com dimensões conferidas. O cliente operador emite esse payload ao viewer
  somente depois da autenticação e da montagem completa.
- Limites locais, deliberadamente mais restritos: 4096×2160 pixels no total,
  8192 em cada dimensão, 1,5 MiB comprimido, 64 MiB de alocação do decoder e dois
  segundos para concluir um frame. Erro fecha o receptor e descarta seu buffer.
  Frames muito grandes para esse prazo devem ser reduzidos na futura captura;
  não há promessa de vídeo fluido com os limites experimentais atuais do relay.
- `session_input.rs` transforma mensagens em payloads nativos tipados sem chamar
  Enigo. Exige CONTROL, campos de entrada corretos, sequência estrita,
  coordenadas finitas e limites de texto/delta. VIEW, entrada inválida e uso depois
  de fechamento são recusados. O argumento de escopo não é prova de autorização:
  deverá vir exclusivamente do vínculo nativo revalidado, nunca do renderer.
- `session_pipeline.rs` mantém a negação incondicional de disponibilidade. Além
  dos comandos IPC já bloqueados, `CaptureManager.start` e os métodos de injeção
  do `InputManager` consultam esse gate antes de iniciar captura ou injetar entrada.
  Parar captura e liberar modificadores continuam permitidos como limpeza.
- `RemoteCanvasViewer` cancela callbacks antigos de imagem, limpa o canvas sem
  sessão conectada e valida dimensões antes de alocar seu buffer. Somente imagens
  decodificadas/desenhadas contam como frames; placeholders não representam FPS.

## Integração ainda obrigatória antes de liberar

1. Concluir e revisar contrato criptográfico interoperável: autenticar chaves das
   duas pontas, vincular pedido/identidades/papel/geração, novas chaves a cada conexão
   e antirreplay entre reconexões. Os codecs aqui não implementam criptografia.
2. Após decriptação autenticada, vincular cada receptor ao pedido, dispositivo,
   operador, monitor consentido e geração de conexão. Revalidar `relay_binding`,
   identidade, concessão e bloqueios persistentes antes de cada captura/entrada e
   novamente antes de transmitir/emitir. CONTROL é necessário para entrada.
3. Conectar captura ao canal nativo limitado, sem emitir tela antes de autorização;
   encaminhar somente frames completos ao renderer. Na perda de comunicação,
   revogação ou expiração: fechar canal, descartar frames/entrada pendentes, parar
   captura e liberar todas as teclas/botões pressionados. O estado antigo não pode
   autorizar uma reconexão nem restaurar consentimento após reinício.
4. Exercitar as corridas entre validação e execução nativa e entre revogação e envio.
   O monitor de revogação remoto atual é periódico, não instantâneo. Seleção de
   monitor e rastreamento de todas as teclas/botões ainda precisam ser ligados ao
   diálogo e ao ciclo real; não basta remover o gate.
5. Validar IPC/Tauri instalado, diálogo humano, captura e comandos no host, API e
   banco reais e duas máquinas. Não há essa comprovação nesta entrega.

## Validações reproduzíveis

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib session_pipeline -- --test-threads=1`

Testes offline geram RGBA artificial, comprimem, fragmentam, reconstroem e decodificam
JPEG. Um teste chama o validador TypeScript real da API via Node 24; não usa rede,
banco, chaves ou pixels reais da tela. Exercitam limites, corrupção, metadados,
replay, timeout, fechamento e CONTROL. Isso comprova preparação de codecs, não uma
sessão remota. Testes do renderer usam Image/canvas controlados em ambiente headless.

## Dependência de integração ainda incompleta

Na retomada de 13/11/2026, a API confirmou que não existe contrato integrado mais
recente: `transport-nonce.ts` e as provas mútua/criptográfica continuam isolados.
O relay real não chama o handshake. Faltam cadastro confiável da chave do operador,
mensagens finais de handshake e validação/consumo transacionais junto à autorização,
revogação e auditoria. Um nonce persistente isolado não habilita mídia segura.
Não foi feita integração fictícia nem removido o gate para contornar essa lacuna.

Dois novos testes em `relay_wire_tests.rs`, com fixture em `relay_fixture.mjs`,
verificam a fronteira atual em TLS local:

- Um cliente Rust construído para o teste completa o join e envia JPEG artificial
  válido ao relay real, sem habilitar a opção experimental. O relay fecha as duas
  pontas e não encaminha o frame.
- O fixture injeta um frame diretamente no socket nativo, imitando um relay que
  não respeita o protocolo atual. O cliente desktop recusa a mensagem, fecha o
  socket e elimina a fila de envio. A injeção existe apenas no subprocesso de teste.

Executar com o filtro `--lib relay_wire -- --test-threads=1`. Os testes também
exercitam sinalização, certificado/hostname, revogação, expiração e perda abrupta de
rede. Identidades/banco continuam simulados; certificados são temporários e não
alteram a confiança do Windows. Esses testes negativos não comprovam transmissão
de tela, execução de comandos, handshake autenticado, aplicação instalada ou duas
máquinas. O próximo incremento precisa vir do contrato integrado da API antes de
ligar os codecs offline ao canal e aos drivers nativos.
