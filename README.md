# Domus RemoteDesk — Suporte & Helpdesk Corporativo

Plataforma proprietária de controle e assistência remota a estações de trabalho e servidores, desenvolvida pela **Domus — Sua Solução Digital**.

O código-fonte do RemoteDesk é proprietário, com todos os direitos reservados.
As dependências listadas em [Third-Party Notices](THIRD-PARTY-NOTICES.md) têm
licenças próprias.

[Pareamento MCP de diagnóstico no Windows](docs/MCP-WINDOWS.md)

As notas exibidas em **Configurações → Atualizações** vêm do campo `changelog`
de `GET /download/info`. O catálogo versionado fica em
`packages/api/src/services/release-notes.ts`.

---

## 🛠️ Stack Tecnológica

* **Desktop:** Tauri 2.0 (Rust) + React 19 + TypeScript + TailwindCSS + Lucide Icons
* **API de Retaguarda:** Fastify + TypeScript + Zod + JWT
* **Banco de Dados & ORM:** PostgreSQL + Prisma (pedidos e eventos de auditoria; a migration atual protege a trilha ativa contra `UPDATE` e `DELETE`)
* **Infraestrutura de piloto:** PostgreSQL 16, API Fastify atrás de HTTPS e relay TCP/TLS da própria API. O Compose com `hbbs`/`hbbr` é legado e não representa o transporte usado pelo desktop atual.

---

## 🚀 Como Iniciar & Operar

O projeto utiliza um CLI operacional interativo inspirado no padrão da Autocom3:

```bash
# Instalação das dependências do monorepo (pnpm)
pnpm install

# Abrir o CLI Operacional unificado
pnpm ops
# ou
npm run ops
```

### Opções do Menu `pnpm ops`:
* `[1] APP DESKTOP (TAURI)`: Submenu para Tauri + Vite, release compilado e diagnóstico somente leitura. Requer Rust no modo dev; a primeira compilação pode demorar. O launcher preserva processos/arquivos e não confunde PID com janela visível.
* `[2] BUILDS DO PROJETO`: Gera o instalador NSIS, assets frontend ou compila a API.
* `[3] BANCO & BACKUPS`: Dispara backup seguro compactado fora da árvore git.
* `[4] TESTES TYPESCRIPT`: Executa as suítes pnpm; os testes Rust continuam explícitos no workflow Windows e no comando `cargo test` do desktop.
* `[5] DIAGNÓSTICOS`: Valida tipagem, ESLint, limite de linhas e o preflight do piloto.
* `[6] PREFLIGHT DO PILOTO`: Confere ferramentas, configuração, Compose e artefato sem iniciar serviços ou alterar arquivos.
* `[7] API & VPS HOSTINGER`: Operações remotas; deploy e mudanças no banco exigem autorização específica.
* `[8] DESIGN SYSTEM (SITE)`: Abre somente a galeria no navegador em `http://127.0.0.1:1421`; não inicia o Tauri nem autentica na API.

Para abrir diretamente o aplicativo com o frontend, use `pnpm dev:app`.
Para trabalhar somente no frontend pelo navegador, use `pnpm dev:desktop`.
O Tauri inicia o Vite automaticamente pelo `beforeDevCommand`; não é necessário
iniciar os dois separadamente.

Se o processo iniciar sem janela, consulte [Inicialização no Windows](docs/INICIALIZACAO-WINDOWS.md)
e registre o último marcador `[startup]` no terminal. O carregamento da proteção
local ocorre fora da thread da interface; comandos ficam bloqueados até terminar.

A galeria não aparece no aplicativo, inclusive em desenvolvimento. Para abri-la
sem o menu, execute `pnpm dev:design-system`. As portas 1420 (aplicação) e 1421
(galeria) permitem trabalhar nas duas interfaces ao mesmo tempo.

A URL padrão do desktop é `https://desk.reolicodeapi.com`. Para desenvolver contra
uma API local, defina `VITE_API_URL=http://localhost:3001` no ambiente do Vite.
Essa variável é pública e não deve conter credenciais. A VPS aceita atualmente a
origem do aplicativo instalado (`http://tauri.localhost`). A nova jornada por
código faz HTTP pelo processo nativo, com validação TLS e endpoints fixos, inclusive
no Tauri em desenvolvimento. Não é necessário ampliar CORS para essa jornada.
As ferramentas legadas que usam fetch no Vite continuam exigindo origem compatível;
não use wildcard para contornar essa diferença.

Deploy fica no submenu [7] e exige autorização específica, assim como mudanças
no banco. Siga os procedimentos revisados do ambiente; limpeza destrutiva não
faz parte do menu.

Para avaliar o candidato atual, comece pelo [guia de suporte simplificado](docs/SUPORTE-SIMPLIFICADO.md).
Os achados e próximos incrementos estão na [revisão de usabilidade](docs/REVISAO-USABILIDADE-2026-11-17.md).

## Suporte simplificado

- Em **Conexão → Receber suporte**, gere um código, revise o pedido no Windows
  e autorize um monitor. O computador atendido não precisa de e-mail ou senha.
- Em **Conexão → Prestar suporte**, abra o login do prestador. Você também
  pode ativar esse modo em **Configurações**. Somente o prestador entra com conta.
  O primeiro login prepara a chave deste Windows e preserva outras identidades.
- Convites são de uso único e duram dez minutos. A opção recorrente vincula uma
  conta/chave de prestador após aprovação local e pode ser revogada pelas duas
  pontas. Não existe acesso desassistido nem segredo vitalício reutilizável.
- **Histórico** mostra os eventos da API. IDs, versões de chave e parâmetros de
  transporte ficam fora do fluxo principal, em ferramentas avançadas.

Essa jornada exige a API e a migration novas; não funciona contra uma implantação
anterior. Veja [operação e teste do suporte simplificado](docs/SUPORTE-SIMPLIFICADO.md)
e o [contrato da API](packages/api/SUPPORT_CODES.md). A implementação preserva os
prazos curtos e as barreiras de segurança do piloto; não é aceite de produção.

---

## 🏛️ Governança & Boas Práticas

* Limite de código: nenhum arquivo de código ultrapassa **750 linhas** (`pnpm check:lines`).
* Isolamento de segredos: chaves, `.env` e backups são estritamente mantidos fora do controle de versão (ver `docs/02-PADROES-ARQUITETURA.md` e `.gitignore`).
* Deploy e Operações na VPS: Gerenciamento da API em produção via `pnpm ops:vps` (ver [docs/DEPLOY-VPS-HOSTINGER.md](./docs/DEPLOY-VPS-HOSTINGER.md)).


## Banco e inicializacao local

Requer Node.js 24, pnpm 10 e PostgreSQL 16. Crie um banco vazio e configure DATABASE_URL, JWT_SECRET e CORS_ORIGIN no ambiente do processo usando .env.example como referencia. Em desenvolvimento a origem é `http://localhost:1420`; no instalador Windows atual é `http://tauri.localhost`. A URL de destino da API continua sendo HTTPS. Gere segredos proprios. O Prisma tambem le .env em packages/database; a API requer variaveis no ambiente.

```bash
pnpm install --frozen-lockfile
pnpm --filter @remotedesk/database prisma:validate
pnpm --filter @remotedesk/database prisma:generate
pnpm --filter @remotedesk/database prisma:migrate:deploy
pnpm --filter @remotedesk/database prisma:seed
pnpm build:api
pnpm --filter @remotedesk/api start
```

`pnpm dev:api` compila e inicia o mesmo servidor. Reinicie após editar o código.
Por padrão, a API HTTP escuta em `127.0.0.1:3001`. Para o piloto, configure o proxy HTTPS e o relay TLS conforme a [documentação de sinalização](./packages/api/SIGNALING_RELAY.md) e o [mapa operacional](./packages/api/OPERATIONS.md). O Compose em `infra/docker` executa PostgreSQL e a API/relay Fastify; não inclui proxy, firewall ou monitoramento. Revise suas limitações antes de usar. O cliente nativo usa o relay do Fastify.

A seed cria somente papéis. Crie o primeiro administrador seguindo o [procedimento de bootstrap](./packages/api/AUTH_BOOTSTRAP.md). A migration inicial pressupõe um banco vazio. Para bancos existentes, revise o baseline antes de aplicar migrations. A CI valida as migrations e a seed em PostgreSQL descartável. A especificação HTTP está em `/openapi.json`.

## Backup e restauração

Para o ensaio completo e os critérios de abort, consulte o [runbook de backup
e restauração](docs/BACKUP-RESTAURACAO.md).

Com `DATABASE_URL` contendo host, banco, usuário e senha explícitos e o cliente PostgreSQL compatível no PATH, execute
`node packages/database/scripts/backup.js`. O comando grava um dump compactado
fora do Git, em `~/.domus_backups/remotedesk`, e imprime o caminho somente após
sucesso. Arquivos com extensão `.partial` indicam um dump incompleto.

Restaure apenas dumps de origem confiável, de preferência em um cluster descartável.
Configure `PGHOST`, `PGPORT`, `PGUSER` e `PGPASSWORD` para uma função de recuperação
com permissão de criar banco, além de `RESTORE_DUMP_FILE` e um nome novo iniciado por
`remotedesk_restore_` em `RESTORE_DATABASE_NAME`. Execute
`node packages/database/scripts/verify-restore.js`. O script recusa reutilizar ou
apagar banco existente, restaura em transação única sem proprietários nem ACLs do
ambiente de origem e confirma tabelas e migrations.
Falhas deixam o banco isolado para inspeção; a remoção é sempre manual e revisada.
Confira também contas e registros antes de qualquer troca de conexão. O dump cobre
o banco da aplicação. Certificados TLS e segredos da API exigem backup separado.
