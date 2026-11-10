# Third-Party Notices & Licenses — Domus RemoteDesk

Este documento registra todas as dependências de terceiros, frameworks e bibliotecas utilizados no projeto **Domus RemoteDesk**, em conformidade com as diretrizes de governança e auditoria da Fase 1 (RELATORIO-TIME-v2 §10.3 e §10.4).

O RemoteDesk é um produto de software proprietário comercial da **Domus — Sua Solução Digital**. Nenhuma dependência com licenciamento de contaminação recíproca (AGPL / GPL) é distribuída dentro do instalador ou do runtime do aplicativo do cliente.

---

## 1. Núcleo Desktop & Frontend (`apps/desktop`)

| Pacote / Dependência | Licença | Origem / Repositório | Finalidade |
| :--- | :--- | :--- | :--- |
| **Tauri 2** (`@tauri-apps/api`, `tauri`) | Apache-2.0 ou MIT | [tauri-apps/tauri](https://github.com/tauri-apps/tauri) | Orquestração nativa desktop multi-plataforma leve |
| **React 19 & React DOM** | MIT | [facebook/react](https://github.com/facebook/react) | Biblioteca de renderização da interface web |
| **TypeScript** | Apache-2.0 | [microsoft/TypeScript](https://github.com/microsoft/TypeScript) | Tipagem estática em tempo de compilação |
| **TailwindCSS** | MIT | [tailwindlabs/tailwindcss](https://github.com/tailwindlabs/tailwindcss) | Framework CSS utilitário com tokens semânticos |
| **Lucide Icons** (`lucide-react`) | ISC | [lucide-icons/lucide](https://github.com/lucide-icons/lucide) | Conjunto de ícones vetoriais acessíveis |
| **Radix UI** (Base do Shadcn) | MIT | [radix-ui/primitives](https://github.com/radix-ui/primitives) | Primitivas headless e acessíveis para UI |
| **clsx** & **tailwind-merge** | MIT | [lukeed/clsx](https://github.com/lukeed/clsx) | Concatenação e fusão segura de classes CSS |
| **Vitest** | MIT | [vitest-dev/vitest](https://github.com/vitest-dev/vitest) | Suíte de testes unitários rápidos |

---

## 2. Backend de Retaguarda (`packages/api`)

| Pacote / Dependência | Licença | Origem / Repositório | Finalidade |
| :--- | :--- | :--- | :--- |
| **Fastify** | MIT | [fastify/fastify](https://github.com/fastify/fastify) | Framework HTTP de alta performance para a API |
| **@fastify/jwt** | MIT | [fastify/fastify-jwt](https://github.com/fastify/fastify-jwt) | Autenticação stateless de operadores e técnicos |
| **@fastify/cors** | MIT | [fastify/fastify-cors](https://github.com/fastify/fastify-cors) | Controle de cabeçalhos de origem cruzada |
| **Zod** | MIT | [colinhacks/zod](https://github.com/colinhacks/zod) | Validação estrita de esquemas e contratos de dados |

---

## 3. Banco de Dados & ORM (`packages/database`)

| Pacote / Dependência | Licença | Origem / Repositório | Finalidade |
| :--- | :--- | :--- | :--- |
| **Prisma ORM** (`@prisma/client`, `prisma`) | Apache-2.0 | [prisma/prisma](https://github.com/prisma/prisma) | Mapeamento objeto-relacional tipado |
| **PostgreSQL** | PostgreSQL License | [postgres/postgres](https://www.postgresql.org) | Sistema de banco de dados relacional robusto |

---

## 4. Declaração de Risco Mitigado (AGPL-3.0)

O servidor open-source de sinalização (Rendezvous/Relay) testado durante spikes (`hbbs` / `hbbr`) possui licença AGPL-3.0:
* **Uso Restrito:** É executado exclusivamente como serviço isolado de infraestrutura de rede na VPS (Docker container), **sem modificação de código-fonte**.
* **Isolamento Total:** **NENHUM** binário, biblioteca ou código de runtime sob AGPL-3.0 é empacotado ou distribuído dentro dos instaladores (`.exe` / `.msi`) do aplicativo Domus RemoteDesk.
