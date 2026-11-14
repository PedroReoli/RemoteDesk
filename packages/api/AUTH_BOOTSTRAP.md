# Autenticação inicial

O endpoint `POST /api/v1/auth/login` emite um JWT válido por 15 minutos para uma conta ativa. A API consulta o usuário no banco a cada requisição protegida por JWT: desativação, exclusão lógica e alteração de papel passam a valer na próxima requisição. Senhas usam scrypt com salt aleatório; a resposta de login não é persistida pelo mecanismo de idempotência e recebe `Cache-Control: no-store`.

Após aplicar as migrations em um banco vazio, o administrador pode ser criado localmente com `node packages/database/scripts/bootstrap-admin.mjs`: informe `BOOTSTRAP_EMAIL` e `BOOTSTRAP_NAME` no ambiente e envie a senha de 15 a 256 caracteres pela entrada padrão privada. Não coloque a senha em argumentos, histórico de shell, arquivo compartilhado ou logs. O script recusa entrada interativa com eco e recusa criar conta se já houver qualquer usuário; um bloqueio transacional serializa invocações concorrentes do bootstrap. A CI executa esse fluxo em PostgreSQL 16 descartável; um banco existente continua exigindo revisão de baseline antes das migrations.

Use TLS para transporte de credenciais, segredo JWT forte e limites de autenticação apropriados no proxy. O limite local da API é por IP e por processo. Não há MFA, troca de senha ou revogação individual de JWT. Desativar a conta invalida o acesso no próximo pedido. A leitura do catálogo aplica concessões por dispositivo para contas sem privilégio administrativo, e a escrita exige uma conta administrativa ativa.

O replay de idempotência permanece indisponível (503) nas mutações de `/api/v1/`, exceto a criação de pedido em `session-requests`, que revalida identidade e concessão dentro da transação; veja `SESSION_REQUESTS.md`. Login ignora a chave para nunca guardar credenciais ou tokens. Sessões e MCP permanecem bloqueados (503); autenticação de operador não comprova identidade de agente nem consentimento no host.

## Provisionar um operador

Com acesso administrativo ao banco e após o bootstrap, defina `OPERATOR_EMAIL` e `OPERATOR_NAME` e execute `pnpm --filter @remotedesk/database exec node scripts/create-operator.mjs`, enviando a senha pela entrada padrão privada. O comando exige um administrador ativo no banco, cria somente o papel `OPERATOR` e rejeita um e-mail já cadastrado. A saída fornece o ID da conta para concessões explícitas por dispositivo. A conta começa sem concessões.
