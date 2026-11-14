# Dados e privacidade no RemoteDesk

Este inventário descreve o comportamento observado no código para preparar o piloto e apoiar as decisões de operação e privacidade.

| Dados | Onde ficam e para que são usados |
| --- | --- |
| Nome, e-mail, hash de senha e estado da conta | PostgreSQL, para autenticar o operador e verificar se a conta continua ativa. A senha usa scrypt com salt. |
| Hostname, empresa, versão do sistema, chave pública e concessões | PostgreSQL, para identificar o dispositivo e controlar quem pode consultá-lo ou solicitar uma sessão. O catálogo exige JWT de conta ativa e aplica a concessão por dispositivo para contas sem papel administrativo. |
| Pareamento e identidade | O PostgreSQL armazena hashes de convites e desafios e chaves públicas. O desktop protege as chaves privadas no Windows com DPAPI vinculada ao usuário. |
| Pedidos, autorização e auditoria | Os eventos associam identificadores de operador, dispositivo e pedido, ação, resultado e horário. Algumas rotas registram IP e identificador de correlação. O relay registra abertura, handshake e encerramento observado, mas esses eventos precisam de evidência adicional para demonstrar que tela ou entrada foram efetivamente compartilhadas. |
| Tela e entrada | O caminho experimental transporta imagens e eventos de mouse e teclado. O schema contém modelos de gravação e consentimento, mas o fluxo ativo revisado não grava vídeo nesses modelos. A tela do host pode conter dados pessoais e segredos de outros aplicativos. |
| Logs e backups | Os logs da API e do proxy podem incluir endereços e caminhos de requisição. O dump do banco contém seus registros, inclusive hashes e auditoria. O [procedimento de recuperação](../README.md#backup-e-restauração) cobre o banco. Certificados e segredos são tratados separadamente. |

## Decisões antes do uso com dados reais

- Definir responsável pelo tratamento, finalidade, base legal e informação apresentada aos operadores e às pessoas atendidas. O aceite técnico no host autoriza a interação daquela sessão.
- Definir quem pode consultar e exportar dados de conta, dispositivo, auditoria, logs e backups, e como identificar registros associados a um titular.
- Definir prazos e responsáveis por retenção, exclusão ou anonimização, com tratamento de cópias de segurança restauradas e dos eventos sujeitos a preservação.
- Definir se haverá gravação e, se aprovada, onde será armazenada e quem poderá acessá-la. Usar telas e contas com conteúdo de teste no [aceite Windows](PILOTO-WINDOWS.md).

A exclusão lógica de contas e dispositivos e a expiração de credenciais atendem ao ciclo operacional. O fluxo de exportação e exclusão para titulares e a retenção de backups ainda precisam de definição e implementação.
