# Suporte por código e autorização recorrente

O host não usa conta nem senha: `POST /api/v1/support/enroll` exige prova Ed25519
fresca sobre `["remotedesk-host:v1", publicKey, timestamp, nonce, hostname]`.
O ID deriva da chave, e a repetição não muda `pairedAt` nem restaura identidade
revogada. Não há concessão administrativa implícita. Depois, o host usa o desafio
de agente existente e mantém seu JWT somente no Rust.

`POST /support/host/codes` exige agente válido e um código `RD1.<SPKI>.<segredo>`.
O segredo possui 128 bits aleatórios, é gerado no Windows, e o banco conserva
somente SHA-256 do código inteiro. A chave pública incorporada permite ao prestador
conferir a identidade do host sem confiar em uma substituição recebida da API.
Não use códigos em URL, logs ou relatórios. A interface mostra o código somente
até consumo, expiração ou cancelamento; não o persiste no navegador.

Convites duram dez minutos. ONCE permite uma única solicitação e não cria grant
administrativo permanente. RECURRING também é consumido uma vez, fica ligado à
conta e chave do primeiro prestador e só perde a expiração após o host aprovar o
pedido. A janela nativa descreve essa autorização. A autorização recorrente permite
novos pedidos da mesma conta/chave, nunca sessão desassistida. Revogação e rotação
de chave invalidam o vínculo para novas conexões. O host ou o prestador vinculado
podem revogar; pedidos ativos são revogados na mesma transação e auditados.

Resgate exige conta ativa ADMIN/OPERATOR e identidade de operador registrada.
O modo prestador da interface é apenas preferência visual. O resgate é serializado
pelo lock de dispositivo; corridas têm um vencedor. Falha da auditoria reverte a
transação. Limites: dez resgates/minuto/conta, dez inscrições/minuto/IP, 20 convites
ou autorizações ativos por dispositivo, 10 mil hosts autocadastrados, além do rate
limit global existente. Não há remoção automática de histórico ou decisão de retenção.

`session_requests.supportCodeId` identifica esse caminho. `sessionAccess` substitui
o grant somente nesses pedidos e confere vínculo, escopo, prazo, revogação e chave
atual. O transporte, as decisões e o início nativo revalidam esse acesso. Pedidos
legados continuam exigindo seus grants anteriores. O endpoint legado de preflight
de grants não é usado na jornada por código.

Pedido, credencial de agente, lease, assinatura mútua, confirmação de identidade
por canal independente, prova de vida e autorização nativa por monitor continuam
obrigatórios. Os prazos de segurança do piloto foram preservados: pedido de dois
minutos e JWT de agente de até dois minutos também limitam a conexão atual. Vínculo
recorrente não estende uma sessão nem reutiliza aprovação anterior.

A migration `20261117000000_support_codes` adiciona tabelas/colunas e permite
`clientCompanyId` nulo para hosts autocadastrados. Nenhuma empresa ou dispositivo
existente é removido ou reassociado. Não faça rollback destrutivo: uma API anterior
não conhece o campo nulo, portanto exige revisão de compatibilidade antes de downgrade.
