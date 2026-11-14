# Sessão remota: limites e requisitos

As leituras do catálogo exigem uma conta ativa com JWT. Administradores veem todos os dispositivos ativos. As demais contas veem apenas dispositivos com concessão ativa. O filtro de empresa restringe os resultados desse catálogo. Cadastro e atualização de status exigem JWT de administrador. O estado online do catálogo é uma marca administrativa, sem comprovação de presença do dispositivo. As rotas legadas de sessão e MCP permanecem bloqueadas.

As rotas de sessão e MCP estão bloqueadas por guardas e retornam 503 após autorização.

Um administrador autenticado pode registrar ou revogar concessões VIEW/CONTROL em `device_grants`. As concessões são verificadas no catálogo, nos pedidos de sessão e no relay. A revogação encerra os pedidos pendentes e aprovados do mesmo operador, dispositivo e escopo, com auditoria na mesma transação.

O backend oferece convite de pareamento de uso único, com expiração de cinco minutos, condicionado a uma concessão VIEW ativa. A aceitação exige prova Ed25519 e vincula a chave pública ao dispositivo por até 30 dias. A revogação administrativa invalida a identidade e convites pendentes; operações e auditoria são transacionais. O convite deve ser transmitido somente por canal seguro e TLS, que ainda precisam ser configurados na implantação. O backend guarda somente o hash do convite e a chave pública.

O agente pode obter desafio de 60 segundos mediante assinatura Ed25519 de timestamp e nonce único, com tolerância de relógio de 30 segundos. A verificação retorna token próprio de dois minutos; `/agent-auth/me` revalida identidade, versão e revogação no banco. O token não é credencial de operador e não habilita sessão. Cada dispositivo aceita até três desafios pendentes; até 100 desafios antigos são removidos por emissão válida, mantendo ao menos três minutos após sua expiração para não invalidar tokens em uso. Ainda é necessário rate limit distribuído e validar concorrência em PostgreSQL. O desktop precisa ser atualizado para assinar a emissão do desafio; o novo contrato ainda não foi validado de ponta a ponta.

`POST /api/v1/session-authorization/check` verifica a identidade do operador e sua concessão para a ação e dispositivo; informa identidade de agente indisponível ou requisitos de consentimento e transporte. Sempre retorna `authorized: false` em caso de sucesso, sem iniciar sessão ou afirmar que houve consentimento. A verificação é pontual e não garante autorização contínua, consentimento local ou encerramento de uma conexão.

O fluxo preparatório de solicitações e decisões do agente está descrito em `SESSION_REQUESTS.md`; aprovação é uma declaração autenticada do agente e não comprova um diálogo humano local. Não habilita transporte nem controle.

O desktop integra pareamento, consentimento nativo, transporte cifrado e uma ponte experimental de imagem e entrada. A validação automatizada cobre partes desse caminho com dados de teste. O [aceite em dois computadores Windows](../../docs/PILOTO-WINDOWS.md) permanece pendente.

Antes de ativar acesso remoto, implementar e testar em conjunto:

1. Identidade persistente do agente, prova de posse da chave e pareamento com expiração, uso único e revogação; associar dispositivo à empresa sem confiar em ID fornecido pelo cliente.
2. Identidade autenticada e ativa de operador, concessões por dispositivo e ação, checadas no servidor e no agente em cada sessão, sem credencial global de operador como identidade do agente.
3. Solicitação local visível, consentimento explícito para visualização e controle separados, indicador e encerramento pelo usuário remoto; revogação deve interromper mídia e entrada imediatamente, inclusive em perda de conexão.
4. Sinalização autenticada e transporte criptografado ponta a ponta com validação de identidade dos pares, proteção contra repetição, expiração e relay quando necessário; limitar mensagens e conexões. Não encaminhar entrada até que autorização e consentimento estejam confirmados em ambos os lados.
5. Completar a auditoria da conexão ativa e de seu encerramento. Hoje existem eventos de pedido, concessão e handshake. O handshake não comprova que o host iniciou o compartilhamento.
6. Testes adversariais, integração com PostgreSQL e validação com duas máquinas e redes distintas, incluindo revogação durante controle, falhas de rede e reinício do servidor.

LGPD: vínculo do titular aos registros, exportação, exclusão, retenção, bases legais e tratamento de gravações e backups ainda exigem decisão de produto e jurídica; não há política implementada ou exclusão autorizada por este documento. Não reutilizar código de projetos externos sem revisar as licenças dos componentes e suas obrigações.
