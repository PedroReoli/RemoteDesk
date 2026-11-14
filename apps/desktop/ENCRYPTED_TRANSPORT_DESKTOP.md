# Transporte cifrado experimental no desktop

Estado atual da integração física: [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md).
O caminho dedicado exige diálogo Windows por monitor e provas frescas; sua execução
real ainda não foi validada. As descrições de bloqueio de drivers abaixo registram
a entrega anterior, antes dessa ponte. Os comandos genéricos antigos seguem negados.

Handshake mútuo, derivação de chaves, confirmação cifrada e codecs estão ligados
ao canal nativo. Dois clientes Rust locais trocaram JPEG artificial e payloads de
mouse/teclado em TLS real pelo relay existente. **Isso não captura a tela nem
executa mouse/teclado no sistema.** Os drivers continuam bloqueados, e o cliente
normal valida/descarta os dados recebidos sem emitir pixels ao renderer.

## Cifra e binding

- Identidades Ed25519 DPAPI e pin remoto conferido pelo procedimento de
  `MUTUAL_HANDSHAKE_DESKTOP.md`. Somente prova remota válida e confirmação do relay
  permitem derivar a sessão. O renderer não recebe segredos nem chaves derivadas.
- X25519 fresca por conexão, verificação da chave pública local e rejeição de
  pontos não contributivos. HKDF-SHA256: salt = SHA-256 do JSON compacto
  `["remotedesk-e2e:v1",requestId,operatorId,deviceId,operatorPublicKey,agentPublicKey]`,
  info = UTF-8 `remotedesk-e2e-keys:v1`, 64 bytes de material. Primeiros 32 bytes:
  operador→agente; últimos 32: agente→operador. Esse formato é interoperável com o
  helper `packages/api/src/services/experimental-e2e.ts`.
- AES-256-GCM via `ring`. Nonce de 12 bytes: quatro zeros e contador u64 big-endian.
  AAD: contextHash, byte de direção (operador=0/agente=1) e contador u64 big-endian.
  As direções têm chaves distintas. Contadores começam em zero, nunca reiniciam
  na conexão e rejeitam lacunas/repetição; limite inferior a Number.MAX_SAFE_INTEGER.
  Novas conexões exigem novo handshake/chaves; não há retomada de contadores.
- Buffers próprios de chave/segredo usam zeroização; falha de autenticação encerra
  a cifra e apaga suas chaves próprias. As bibliotecas podem manter cópias
  temporárias sem garantia de apagamento físico imediato. Nada é gravado em log
  de produção. O shared secret e a seed efêmera são descartados após a derivação.

## Envelope sobre o relay existente

Sem alterar a API, usa o sinal ICE como portador opaco. Isso é uma extensão
experimental de aplicação entre clientes, não uma liberação do plano de dados
JPEG em claro que o relay restringe a testes.

```json
{"type":"signal","kind":"ice","payload":"JSON_DO_ENVELOPE_CIFRADO"}
```

```json
{"type":"remotedesk-cipher:v1","packet":{"seq":0,"ciphertext":"BASE64URL","tag":"BASE64URL_16_BYTES"}}
```

Plaintext autenticado antes de cifrar:

```json
{"type":"remotedesk-data:v1","requestId":"...","scope":"VIEW","nonce":"NONCE_DO_HANDSHAKE","message":{"type":"key-confirm"}}
```

Cada ponta envia `key-confirm` como primeiro pacote cifrado. O receptor verifica
pedido, escopo e nonce contra seu vínculo nativo e só aceita mensagens de dados
após a confirmação. Isso autentica escopo/nonce no envelope mesmo que o helper de
derivação experimental não os inclua no hash. Confirmação duplicada fecha o canal.
O contador externo inclui confirmação e dados; `seq` interno dos codecs começa
em zero e é validado separadamente.

Depois, `message` contém o fragmento `frame` ou o objeto `input` documentado em
`SESSION_DATA_PLANE.md`. Somente agente envia JPEG, somente operador envia entrada,
e entrada exige `CONTROL` nas duas pontas. O receiver monta/decodifica JPEG limitado
antes de produzir FramePayload; entrada vira NativeInput tipado sem chamar Enigo.

Limites: envelope ICE cifrado ≤32 KiB, plaintext ≤24 KiB, mensagens internas
≤22 KiB. O encoder aceita fragmentação em 16 KiB para caber após Base64,
metadados e cifra. Sinais diagnósticos não cifrados continuam limitados a 8 KiB;
os limites de imagem, memória, partes e tempo permanecem independentes.
Filas de 8 mensagens, limite do relay de 20 mensagens/s e prazo de credenciais
continuam valendo. Não há promessa de vídeo fluido ou backpressure de produção.

## Permissão, consentimento e falhas

O agente precisa de identidade válida e consentimento local desta execução, com
pedido/ação corretos e sem bloqueio persistente. O operador precisa de pedido
próprio aprovado e identidade local `REGISTERED`. A guard nativa é revalidada
periodicamente e antes de enviar ou aceitar dados cifrados; erro, expiração,
revogação ou rede perdida fecham socket e descartam fila/estado/chaves. Confirmar
chaves tem prazo de 30 segundos. O relay revalida o grant/identidade e pedido ao
encaminhar cada sinal opaco; não conhece o conteúdo nem decide a direção/ação
interna, que o destinatário valida independentemente.

A revogação remota depende de monitor/transações, portanto tem latência. Ainda
faltam vínculo de monitor consentido e uma lease que cubra a corrida entre
autorização e IO nativo, rastreamento/liberação de todos os botões/teclas e prova
do diálogo/IPC instalado. Por isso `session_pipeline::require_available` continua
negando captura e entrada nos comandos e gerenciadores nativos. Os eventos de
JPEG/input validados não são emitidos ao canvas nem executados por drivers.
Não foi criado comando IPC para enviar dados reais; o tipo interno de fila é
restrito ao Rust. O comando de diagnóstico recusa envelopes reservados de cifra
e prova; não serve como endpoint genérico de assinatura ou envio de dados nativos.

O relay ainda vê IDs, chaves públicas, nonce de handshake, tamanho/tempo de pacotes
e pode fechar/reter mensagens. A proteção de conteúdo depende dos pins e provas;
não é anonimato nem uma revisão formal do protocolo ou prontidão de produção.

## Testes e limites observados

- `--lib session_cipher`: interoperabilidade com o helper Node real nos dois
  sentidos; adulteração, replay, lacuna, reflexão, contexto/segredo divergente e
  exaustão de contador.
- `--lib encrypted_session`: binding autenticado de pedido/escopo/nonce,
  confirmação inicial obrigatória, confirmação duplicada, tipos desconhecidos,
  entrada proibida em VIEW e direção errada.
- `--lib encrypted_transport`: dois clientes Rust com identidades DPAPI distintas,
  handshake e confirmação cifrada pelo relay de produção real local; JPEG artificial
  reconstruído/decodificado e payloads de mouse/teclado verificados. O observador
  TLS do relay vê envelopes cifrados, sem os marcadores de plaintext desses dados.
  Rejeitam replay/adulteração e fecham em grant revogado, guard local falsa,
  direção/escopo errados e subprocesso do relay interrompido abruptamente.
- `--lib relay_wire`: inclui regressões de sinalização, handshake, certificado,
  hostname e recusa de mídia em claro. Executar rodadas Rust em sequência no Windows
  para não tentar substituir o executável de teste em uso.

Comando base: `cargo test --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml`.
Os testes usam certificados temporários e DPAPI reais. JWT, PostgreSQL, concessão
e consentimento são fixtures; não demonstram a cadeia instalada com API/banco reais.
Não há captura física, injeção de entrada, sessão em duas máquinas, reboot, medição
de FPS/latência/CPU ou auditoria de início/fim de mídia comprovados. Não é alegado
que uma sessão remota utilizável esteja concluída. Não foram alterados API/banco.
