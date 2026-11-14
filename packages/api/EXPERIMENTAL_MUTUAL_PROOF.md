# Prova mútua experimental

O módulo `experimental-mutual-proof.ts` é usado pelo relay experimental. O desktop implementa o mesmo transcript nos dois papéis e exige que a chave Ed25519 remota seja conferida por canal independente antes de prosseguir. O relay verifica duas assinaturas Ed25519 com chaves confiáveis distintas obtidas do banco, nunca aceitas do peer como autoridade.

Para cada papel (`operator` ou `agent`), assinar em UTF-8 o JSON compacto do array `["remotedesk-mutual-proof:v1",role,requestId,operatorId,deviceId,operatorPublicKey,agentPublicKey,nonce]`, nesta ordem. Chaves efêmeras são X25519 SPKI DER base64url; nonce é 32 bytes base64url; assinaturas são Ed25519 base64url. O formato não é um contrato liberado de produção.

A função isolada aceita replay da mesma prova; o relay usa `transport-nonce.ts` para consumo persistente. As migrations precisam ser aplicadas pelo procedimento normal do projeto. Nenhuma proteção E2E é alegada e controles permanecem bloqueados.

## Relay experimental

Após `ready`, cada ponta pode enviar `{"type":"handshake-key","key":"<X25519 SPKI DER base64url>"}`. Quando ambas chegam, o relay cria nonce persistente de 30 segundos e envia às duas `handshake-challenge`, contendo `requestId`, `operatorId`, `deviceId`, `operatorPublicKey`, `agentPublicKey` e `nonce`. Cada ponta responde `{"type":"handshake-proof","signature":"<assinatura>"}`, assinando o array especificado acima com seu papel. O relay valida as identidades armazenadas, grant e pedido, consome o nonce e grava auditoria em uma transação antes de enviar `handshake-verified`. Uma falha encerra ambas as conexões. Rotação/revogação do operador é verificada pelo monitor periódico, portanto o encerramento não é instantâneo.

Antes de `handshake-verified`, o relay só encaminha a prova de par com papel, assinatura e desafio correspondentes ao handshake em curso; outros sinais e envelopes cifrados são rejeitados. Depois do handshake, a autorização e a versão da identidade do operador são revalidadas antes de cada mensagem e pelo monitor. Sinalização ou `handshake-verified` não autorizam captura ou injeção de entrada. A autorização é verificada antes do envio: uma revogação concorrente ainda pode ocorrer entre a consulta e a entrega, e o monitor periódico não garante encerramento instantâneo.

Esse protocolo é experimental: o relay é uma autoridade para seus próprios dados de identidade. As pontas devem validar independentemente o fingerprint e o consentimento local, impedir operações quando houver perda de comunicação e encerrar o canal em revogação. A comunicação do desktop com API e banco reais e entre computadores ainda não foi demonstrada. É necessária revisão e validação integrada antes de liberar dados reais.
