# Handshake mútuo experimental no desktop

Extensão atual: [NATIVE_IO_DESKTOP.md](./NATIVE_IO_DESKTOP.md). O handshake sozinho
continua sem autorizar IO; a ponte nova exige consentimento nativo do monitor e
revalidação contínua. As limitações de mídia abaixo registram etapas anteriores.

Atualização: derivação/cifra e confirmação de chaves foram integradas sobre ICE,
conforme [ENCRYPTED_TRANSPORT_DESKTOP.md](./ENCRYPTED_TRANSPORT_DESKTOP.md). As
limitações históricas de cifra abaixo antecedem essa extensão. Captura e entrada
continuam bloqueadas.

O cliente nativo implementa os dois papéis do contrato de
`packages/api/EXPERIMENTAL_MUTUAL_PROOF.md`. Isoladamente, o handshake não autoriza
captura/entrada. A ponte dedicada posterior usa o vínculo confirmado para envelopes
cifrados e IO sujeito às condições adicionais de `NATIVE_IO_DESKTOP.md`; o fluxo de
sinalização comum, sozinho, continua sem liberar mídia.

## Uso e confiança

1. Agente pareado e autenticado; operador com identidade Ed25519 `REGISTERED` no
   Windows e API. O pedido deve estar aprovado no diálogo local desta execução.
2. Exibir a chave pública local na aba Pareamento ou Identidade do operador.
   Trocar **apenas a chave pública** por canal autenticado independente do relay.
   A nova exportação SPKI DER base64url é pública; seeds e JWT não são exportados.
3. Na aba Relay TLS, informar em ambas as pontas a chave Ed25519 pública da outra;
   o handshake mútuo é obrigatório e os comandos legados sem pin não são expostos
   ao renderer. O Windows mostra o fingerprint
   SHA-256 e o vínculo origem/pedido/operador/dispositivo para comparação humana,
   com resposta padrão Não. Não aceitar identidade recebida apenas do relay.
4. A identidade local é carregada de DPAPI. Não há geração silenciosa de identidade
   substituta nesse fluxo nem assinador genérico IPC. A confirmação do pin vale só
   para esta conexão; não há confiança automática no primeiro uso ou no servidor.

Conferir uma chave por esse procedimento depende da pessoa usar realmente o canal
independente. Os testes não comprovam essa ação humana nem um diálogo instalado.

## Mensagens e verificação independente

Após `ready`, o cliente gera uma chave X25519 efêmera fresca com RNG do sistema,
mantida no processo, e envia `handshake-key`. Valida o `handshake-challenge` contra
pedido, operador, dispositivo e sua própria chave efêmera, além de formato
canônico das duas chaves e nonce de 32 bytes. Rejeita chaves iguais, não contributivas,
troca da chave local e um segundo challenge na mesma conexão.

Assina o array compacto UTF-8 especificado pela API usando Ed25519. Envia a prova
ao relay via `handshake-proof`. Como a API não entrega a assinatura do outro peer,
o desktop também a envia pelo canal existente de sinalização, sem alterar a API:

```json
{"type":"signal","kind":"ice","payload":"JSON_DO_ENVELOPE"}
```

O envelope JSON compacto tem campos exatos:

```json
{"type":"remotedesk-peer-proof:v1","role":"agent","challenge":{"requestId":"...","operatorId":"...","deviceId":"...","operatorPublicKey":"X25519-SPKI","agentPublicKey":"X25519-SPKI","nonce":"..."},"signature":"ED25519-BASE64URL"}
```

O receptor compara **todos** os campos de challenge com seu contexto e verifica
a assinatura com a chave Ed25519 remota fixada localmente, nunca com uma chave
indicada pelo relay. O outro papel deve usar o mesmo envelope. Somente a combinação
de prova remota válida e `handshake-verified` muda o estado de `handshaking` para
`ready`. A confirmação isolada do relay não basta. Prova duplicada ou inválida
fecha o socket. Diagnóstico do renderer não pode ser enviado durante a verificação.

O nonce é validado no cliente quanto a formato e vínculo assinado à conexão.
Consumo único, prazo e auditoria transacionais permanecem responsabilidade da API;
o desktop não consegue comprovar o estado do PostgreSQL contra um relay malicioso.
Chaves efêmeras novas e comparação exata do transcript impedem aceitar uma prova
de outra conexão, mesmo se um relay tentar reutilizar o nonce. Não se restaura um
handshake de conexão anterior nem se faz reconexão automática.

## Revogação e limites criptográficos

Permanecem validação TLS de certificado/hostname, limite de linhas/filas, prazo de
credencial/pedido, timeout do handshake e revalidação nativa periódica. O agente
continua sujeito ao consentimento desta execução e aos bloqueios persistentes.
O operador verifica também que a chave DPAPI local permanece `REGISTERED` e igual
à usada no handshake. Rotação/revogação locais fecham o relay; o servidor monitora
alteração/revogação remota. Esse monitor não garante interrupção instantânea.
Erro de transporte ou autorização fecha o socket e descarta estado/chaves.

O contrato ainda não define uma mensagem de relay para os pacotes AES-GCM do
helper experimental. `handshake-verified` não libera esse formato; a aplicação
rejeita mídia fora da opção interna de testes. Esta entrega **não** conecta o
helper de cifra aos codecs JPEG/entrada, não implementa confirmação de posse das
chaves derivadas por mensagem cifrada e não demonstra E2E de mídia. O transcript
experimental também precisa de revisão antes de autorizar execução de dados,
incluindo ação/escopo, confirmação de chaves, renovação, limites e ciclo de vida.
`session_pipeline::require_available` continua negando captura e entrada.

## Evidências

`cargo test --locked --offline --manifest-path apps/desktop/src-tauri/Cargo.toml --lib mutual_handshake -- --test-threads=1`

Três testes de protocolo puro e três cenários TLS: Rust como agente e operador,
cada vez com peer Node, conectados ao relay de produção real. Identidades nativas
de teste são carregadas de DPAPI; Node verifica a prova Rust e o Rust verifica
a prova Node. O fixture usa certificados privados temporários, chave pública
remota conhecida, banco e JWT simulados. Não modifica confiança do Windows.

O teste `two_native_mutual` conecta dois clientes Rust simultâneos ao mesmo relay,
com identidades DPAPI distintas. Ambos verificam a assinatura do outro, recebem a
confirmação do servidor e fecham sockets/filas após revogação da concessão no fixture.

Cobertura negativa: assinatura falsa, nonce/contexto alterado, pin errado,
challenge repetido, chave local substituída/não contributiva, prova repetida e
replay entre conexões. A suíte `--lib relay_wire -- --test-threads=1` inclui os testes
de TLS/hostname, revogação, perda abrupta do relay e recusa de mídia indevida.

Não foram validados: duas aplicações Tauri instaladas, IPC/Tauri instalado,
confirmação humana de pins/consentimento, API HTTPS/JWT/PostgreSQL reais
integrados ao desktop, reboot, dois computadores, captura ou comandos reais,
mídia cifrada ou desempenho. Certificados e subprocessos dos testes são removidos;
os diretórios de build/cache permanecem. Nenhuma alteração de API ou banco foi feita.
