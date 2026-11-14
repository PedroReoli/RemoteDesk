# Domus RemoteDesk — Suporte & Helpdesk Corporativo

Plataforma proprietária de controle e assistência remota a estações de trabalho e servidores, desenvolvida pela **Domus — Sua Solução Digital**.

---

## 🛠️ Stack Tecnológica

* **Desktop:** Tauri 2.0 (Rust) + React 19 + TypeScript + TailwindCSS + Lucide Icons
* **API de Retaguarda:** Fastify + TypeScript + Zod + JWT
* **Banco de Dados & ORM:** PostgreSQL + Prisma (Modelagem com histórico de sessões append-only)
* **Infraestrutura VPS (Hostinger São Paulo):** Docker Compose (`hbbs` sinalização + `hbbr` relay + PostgreSQL)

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
* `[1] DEV AMBIENTE`: Inicia o aplicativo desktop localmente.
* `[2] BUILDS DO PROJETO`: Gera instalador desktop ou compila a API.
* `[3] BANCO & BACKUPS`: Dispara backup seguro compactado fora da árvore git.
* `[4] TESTES AUTOMATIZADOS`: Executa a suíte de testes unitários.
* `[5] DIAGNÓSTICOS`: Valida tipagem, ESLint e limite máximo de 750 linhas por arquivo.
* `[6] DEPLOY NA VPS`: Script de atualização atômica na Hostinger com trava de segurança.
* `[7] LIMPAR CACHES LOCAIS`: Limpa caches e artefatos de build locais (`git clean -fdX`).

---

## 🏛️ Governança & Boas Práticas

* Limite de código: nenhum arquivo de código ultrapassa **750 linhas** (`pnpm check:lines`).
* Isolamento de segredos: chaves, `.env` e backups são estritamente mantidos fora do controle de versão (ver `docs/02-PADROES-ARQUITETURA.md` e `.gitignore`).


## Banco e inicializacao local

Requer Node.js 24, pnpm 10 e PostgreSQL 16. Crie um banco vazio e configure DATABASE_URL, JWT_SECRET e CORS_ORIGIN no ambiente do processo usando .env.example como referencia. Gere segredos proprios. O Prisma tambem le .env em packages/database; a API requer variaveis no ambiente.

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
Por padrão, a API HTTP escuta em `127.0.0.1:3001`. Para o piloto, configure o proxy HTTPS e o relay TLS conforme a [documentação de sinalização](./packages/api/SIGNALING_RELAY.md). O Compose em `infra/docker` é um esboço legado com RustDesk e referencia um Dockerfile ausente. O cliente nativo usa o relay do Fastify.

A seed cria somente papéis. Crie o primeiro administrador seguindo o [procedimento de bootstrap](./packages/api/AUTH_BOOTSTRAP.md). A migration inicial pressupõe um banco vazio. Para bancos existentes, revise o baseline antes de aplicar migrations. A CI valida as migrations e a seed em PostgreSQL descartável. A especificação HTTP está em `/openapi.json`.

## Backup e restauração

Com `DATABASE_URL` configurada e o cliente PostgreSQL compatível no PATH, execute
`node packages/database/scripts/backup.js`. O comando grava um dump compactado
fora do Git, em `~/.domus_backups/remotedesk`, e imprime o caminho somente após
sucesso. Arquivos com extensão `.partial` indicam um dump incompleto.

Restaure apenas dumps de origem confiável. Crie um banco isolado vazio, configure
a conexão de destino com as variáveis do cliente PostgreSQL e execute
`pg_restore --exit-on-error --single-transaction --no-owner --dbname=NOME_DO_BANCO_VAZIO CAMINHO_DO_DUMP`.
Confira migrations, contas e registros antes de usar a cópia. O dump cobre o
banco da aplicação. Certificados TLS e segredos da API exigem backup separado.
