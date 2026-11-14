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
A API HTTP escuta em `127.0.0.1:3001` por padrão. Para o piloto, configure o proxy HTTPS e o relay TLS conforme [Sinalização e relay](./packages/api/SIGNALING_RELAY.md). O Compose em `infra/docker` é um esboço legado com RustDesk e referencia um Dockerfile ausente. O cliente nativo usa o relay do Fastify.

A seed cria somente papeis, sem contas nem dados de demonstracao. A API oferece login e bootstrap inicial; veja packages/api/AUTH_BOOTSTRAP.md para criar o primeiro administrador por entrada privada. Para novas migrations em desenvolvimento use prisma:migrate:dev; nao use em producao. A migration inicial pressupoe banco vazio; para banco existente avalie baseline antes de aplicar. A CI cria PostgreSQL descartavel e verifica migration, segunda execucao da seed e diferenca de schema. Ela ainda precisa ser executada no GitHub. API: /docs e /openapi.json.
