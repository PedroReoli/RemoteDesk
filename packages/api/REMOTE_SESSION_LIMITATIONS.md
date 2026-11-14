# Sessão remota: limites e requisitos

O catálogo e os registros de sessão não implementam acesso remoto. O filtro de empresa é apenas um filtro de consulta, não uma autorização por dispositivo ou isolamento de clientes. O heartbeat aceita uma credencial de operador, sem prova de posse da chave do dispositivo. Uma API key aceita pelo guard tem papel OPERATOR e não representa um dispositivo. O código legado de criação de sessão, que aceitava operador indicado pelo cliente e criava `ACTIVE` sem conexão, foi removido; os handlers retornam 503 mesmo se seu guard for retirado. Os handlers MCP legados continuam bloqueados e não devem ser usados como transporte.

As rotas de sessão e MCP estão bloqueadas por guardas e retornam 503 após autorização.

O incremento `device-access/grant` e `device-access/revoke` permite a administrador autenticado registrar ou revogar autorizações VIEW/CONTROL em `device_grants`, com auditoria na mesma transação. Essas concessões são preparatórias: ainda não são aplicadas ao catálogo ou às sessões, não são consentimento e não habilitam controle. A migration precisa ser aplicada e a transação validada em PostgreSQL; os testes atuais usam um substituto de banco.

O backend oferece convite de pareamento de uso único, com expiração de cinco minutos, condicionado a uma concessão VIEW ativa. A aceitação exige prova Ed25519 e vincula a chave pública ao dispositivo por até 30 dias. A revogação administrativa invalida a identidade e convites pendentes; operações e auditoria são transacionais. O convite deve ser transmitido somente por canal seguro e TLS, que ainda precisam ser configurados na implantação. O backend guarda somente o hash do convite e a chave pública.

O agente pode obter desafio de 60 segundos mediante assinatura Ed25519 de timestamp e nonce único, com tolerância de relógio de 30 segundos. A verificação retorna token próprio de dois minutos; `/agent-auth/me` revalida identidade, versão e revogação no banco. O token não é credencial de operador e não habilita sessão. Cada dispositivo aceita até três desafios pendentes; até 100 desafios antigos são removidos por emissão válida, mantendo ao menos três minutos após sua expiração para não invalidar tokens em uso. Ainda é necessário rate limit distribuído e validar concorrência em PostgreSQL. O desktop precisa ser atualizado para assinar a emissão do desafio; o novo contrato ainda não foi validado de ponta a ponta.

`POST /api/v1/session-authorization/check` verifica a identidade do operador e sua concessão para a ação e dispositivo; informa identidade de agente indisponível ou requisitos de consentimento e transporte. Sempre retorna `authorized: false` em caso de sucesso, sem iniciar sessão ou afirmar que houve consentimento. A verificação é pontual e não garante autorização contínua, consentimento local ou encerramento de uma conexão.

O fluxo preparatório de solicitações e decisões do agente está descrito em `SESSION_REQUESTS.md`; aprovação é uma declaração autenticada do agente e não comprova um diálogo humano local. Não habilita transporte nem controle.

Não disponibilizar essas rotas como canal de controle remoto seguro. O desktop possui captura e entrada locais, mas não possui pareamento, transporte, negociação de consentimento ou encerramento remoto entre máquinas.

Antes de ativar acesso remoto, implementar e testar em conjunto:

1. Identidade persistente do agente, prova de posse da chave e pareamento com expiração, uso único e revogação; associar dispositivo à empresa sem confiar em ID fornecido pelo cliente.
2. Identidade autenticada e ativa de operador, concessões por dispositivo e ação, checadas no servidor e no agente em cada sessão, sem credencial global de operador como identidade do agente.
3. Solicitação local visível, consentimento explícito para visualização e controle separados, indicador e encerramento pelo usuário remoto; revogação deve interromper mídia e entrada imediatamente, inclusive em perda de conexão.
4. Sinalização autenticada e transporte criptografado ponta a ponta com validação de identidade dos pares, proteção contra repetição, expiração e relay quando necessário; limitar mensagens e conexões. Não encaminhar entrada até que autorização e consentimento estejam confirmados em ambos os lados.
5. Transições de sessão persistentes e auditáveis, sem marcar conectado antes da conexão real; registrar identidade, dispositivo, concessões, consentimento, revogação e encerramento sem gravar segredos ou conteúdo de tela.
6. Testes adversariais, integração com PostgreSQL e validação com duas máquinas e redes distintas, incluindo revogação durante controle, falhas de rede e reinício do servidor.

LGPD: vínculo do titular aos registros, exportação, exclusão, retenção, bases legais e tratamento de gravações e backups ainda exigem decisão de produto e jurídica; não há política implementada ou exclusão autorizada por este documento. Não reutilizar código de projetos externos sem revisar as licenças dos componentes e suas obrigações.
