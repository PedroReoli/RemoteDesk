# Third-Party Notices — Domus RemoteDesk

Atualizado em 02/12/2026. Este inventário cobre as dependências diretas do runtime
e as ferramentas principais. `pnpm-lock.yaml` e `apps/desktop/src-tauri/Cargo.lock`
são a fonte exata para versões e dependências transitivas do candidato.

O RemoteDesk é software proprietário da **Domus — Sua Solução Digital**. Nenhum
código AGPL/GPL é incorporado ao executável, instalador ou runtime atual.

## Desktop web

| Dependência | Licença | Finalidade |
| :--- | :--- | :--- |
| `@tauri-apps/api` | Apache-2.0 OR MIT | IPC e eventos do desktop Tauri |
| `@radix-ui/react-slot` | MIT | Composição acessível da primitiva Button |
| `class-variance-authority` | Apache-2.0 | Variantes semânticas de componentes |
| `clsx` | MIT | Composição condicional de classes |
| `lucide-react` | ISC | Ícones vetoriais |
| `react`, `react-dom` | MIT | Renderização da interface |
| `tailwind-merge` | MIT | Resolução de classes Tailwind |

## API e banco

| Dependência | Licença | Finalidade |
| :--- | :--- | :--- |
| `fastify` | MIT | Servidor HTTP |
| `@fastify/cors` | MIT | Política de origem |
| `@fastify/helmet` | MIT | Cabeçalhos de segurança |
| `@fastify/jwt` | MIT | Autenticação JWT |
| `@fastify/swagger`, `@fastify/swagger-ui` | MIT | Contrato OpenAPI e documentação |
| `@prisma/client` | Apache-2.0 | Acesso tipado ao PostgreSQL |
| PostgreSQL | PostgreSQL License | Banco relacional implantado separadamente |

## Desktop nativo Rust

| Dependência | Licença | Finalidade |
| :--- | :--- | :--- |
| `tauri`, `tauri-build` | Apache-2.0 OR MIT | Runtime, janela, tray e empacotamento |
| `tauri-plugin-deep-link`, `tauri-plugin-single-instance` | Apache-2.0 OR MIT | Abertura de convite no Windows em uma única instância |
| `xcap` | Apache-2.0 | Captura de monitores |
| `enigo` | MIT | Entrada nativa autorizada |
| `image` | MIT OR Apache-2.0 | Codificação e validação JPEG |
| `serde`, `serde_json` | MIT OR Apache-2.0 | Contratos serializados |
| `tokio`, `tokio-util`, `futures-util` | MIT ou MIT OR Apache-2.0 | Runtime e transporte assíncrono |
| `reqwest`, `native-tls`, `tokio-native-tls` | MIT OR Apache-2.0 ou MIT | HTTPS e TLS nativo |
| `axum` | MIT | Servidor MCP local |
| `rfd` | MIT | Janela nativa de exportação |
| `tauri-plugin-updater` | Apache-2.0 OR MIT | Verificação de assinatura e instalação de atualizações no Windows |
| `ring` | Apache-2.0 AND ISC | AEAD, HKDF e primitivas criptográficas |
| `curve25519-dalek`, `ed25519-dalek` | BSD-3-Clause | Identidade e prova Ed25519/X25519 |
| `sha2`, `base64`, `rand_core`, `zeroize` | MIT OR Apache-2.0 | Hash, codificação, aleatoriedade e limpeza |
| `windows-sys` | MIT OR Apache-2.0 | APIs Windows de segurança e interface |
| `time`, `tempfile` | MIT OR Apache-2.0 | Datas validadas e isolamento de testes |

## Ferramentas não distribuídas no runtime

TypeScript (Apache-2.0), Vite/Vitest/Tailwind CSS/PostCSS/ESLint/Happy DOM (MIT)
e Prisma CLI (Apache-2.0) são usados para compilação, lint, testes ou migrations;
não são embarcados como servidores ou ferramentas no instalador do cliente.

## Código copyleft estudado

Projetos AGPL/GPL, incluindo RustDesk, Zammad, osTicket, GLPI, FreeScout e Znuny,
foram consultados apenas como pesquisa de padrões. Nenhum código desses projetos foi
copiado ou distribuído. Os containers legados `hbbs`/`hbbr` pertencem a spikes
históricos e **não** fazem parte da implantação atual, que usa relay próprio.
