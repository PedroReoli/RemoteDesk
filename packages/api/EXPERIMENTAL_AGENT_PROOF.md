# Prova experimental da identidade do agente

`experimental-agent-proof.ts` verifica Ed25519 usando somente uma chave pareada obtida de fonte confiável. O conteúdo assinado é UTF-8 de JSON compacto, na ordem abaixo:

`["remotedesk-agent-e2e-proof:v1",requestId,operatorId,deviceId,operatorPublicKey,agentPublicKey,nonce]`

Nonce: 32 bytes em base64url; assinatura: Ed25519 em base64url; chave confiável: SPKI DER em base64url. As chaves efêmeras são X25519 SPKI DER em base64url.

Esta primitiva não está integrada ao relay nem ao desktop. Não verifica aprovação, revogação, consumo único de nonce ou identidade do operador. O integrador deve estabelecer esses vínculos de forma segura e usar chaves novas a cada conexão. A assinatura por si só não demonstra criptografia ponta a ponta.
