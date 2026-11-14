# 🗺️ Roadmap de Entregas & Critérios de Aceite (Definition of Done)

Este documento governa as 5 fases do **Domus RemoteDesk**, estabelecendo entregáveis objetivos e condições obrigatórias de saída para cada etapa (baseado em `RELATORIO-TIME-v2.md`).

---

## Status Geral das Fases

| Fase | Título | Status |
| :--- | :--- | :--- |
| **Fase 1** | **Fundação, Monorepo & CLI Ops** | ✅ **CONCLUÍDA** |
| **Fase 2** | **Infraestrutura & Sinalização** | 🧪 Relay próprio implementado; ambiente de piloto pendente |
| **Fase 3** | **Core Desktop, Captura & Streaming** | 🧪 Implementação experimental; validação física pendente |
| **Fase 4** | **Retaguarda, Banco de Dados & Auditoria** | 🧪 Trilha ativa append-only implementada; piloto e política LGPD pendentes |
| **Fase 5** | **Empacotamento, Assinatura & Release** | 🧪 NSIS na CI; assinatura e instalação real pendentes |

---

## 🔹 Fase 1: Fundação, Governança & CLI Ops [CONCLUÍDA]
* **Entregáveis:**
  * Árvore monorepo: `apps/desktop`, `packages/api`, `packages/database`, `packages/shared`, `infra/docker`, `scripts/`.
  * `packageManager` fixado: `pnpm@10.33.0`.
  * `.gitignore` blindado para segredos, chaves e backups.
  * `THIRD-PARTY-NOTICES.md` criado na raiz mapeando licenças.
  * CLI operacional interativo `scripts/ops.js` (`pnpm ops`).
  * Script `scripts/quality/check-lines.js` auditando o teto de 750 linhas.
* **Gate de Saída:**
  * `node scripts/ops.js --dry-run` executa com sucesso.
  * `check-lines.js` validou 100% dos arquivos abaixo de 750 linhas.
  * Commit inicial realizado no branch `master`.

---

## 🔹 Fase 2: Infraestrutura & Sinalização [EM VALIDAÇÃO]
* **Objetivo:** Provisionar PostgreSQL, API HTTPS e o relay TCP/TLS implementado no Fastify para o tráfego autenticado entre as pontas.
* **Entregáveis:**
  * Ambiente isolado de piloto com proxy HTTPS, PostgreSQL 16 e relay TLS.
  * Certificado confiável, segredos próprios e backup/restauração verificados.
  * O Compose `hbbs`/`hbbr` existente é legado e não deve ser implantado como infraestrutura do cliente atual.
* **Critérios de Aceite (DoD):**
  * API acessível somente por HTTPS e relay TLS com hostname validado nas duas pontas.
  * Teste do roteiro `docs/PILOTO-WINDOWS.md` em dois computadores e redes autorizados.

---

## 🔹 Fase 3: Core Desktop, Captura & Streaming
* **Objetivo:** Implementar o fluxo de streaming de vídeo e controle remoto no cliente Tauri.
* **Entregáveis:**
  * Crates Rust de captura de tela de alta performance.
  * Renderizador em Canvas no React com medição de FPS e histerese.
  * Controles de mouse, scroll e teclado (incluindo ABNT2/`ç`).
* **Critérios de Aceite (DoD):**
  * Memória do aplicativo: soma de toda a árvore de processos (Tauri + WebView2) ≤ limites acordados em repouso.
  * Latência de entrada percebida (glass-to-glass) fluida e sem judder.
  * Consentimento de suporte obrigatório antes de iniciar o controle.

---

## 🔹 Fase 4: Retaguarda, Banco de Dados & Auditoria (LGPD)
* **Objetivo:** Conectar o aplicativo à base de dados relacional e ao histórico de chamados da Domus.
* **Entregáveis:**
  * API Fastify com rotas de autenticação e consulta de máquinas autorizadas.
  * Pedidos e eventos de pedido, transporte, mídia e controle persistidos na trilha
    ativa `ai_actions`; a migration append-only rejeita `UPDATE` e `DELETE`.
  * Script `backup.js` disparado pelo CLI `ops` gravando dumps compactados em diretório externo seguro.
* **Critérios de Aceite (DoD):**
  * Isolamento multi-tenant garantido: técnico da empresa A não enxerga estações da empresa B.
  * Cada conexão real deve comprovar eventos de início, encerramento e motivo da
    queda vinculados ao pedido no piloto entre duas máquinas. A política aprovada de
    retenção/exclusão continua obrigatória antes da produção.

---

## 🔹 Fase 5: Empacotamento, Assinatura & Release
* **Objetivo:** Gerar executáveis autônomos (.exe / .msi) para distribuição aos clientes Domus.
* **Entregáveis:**
  * Pipeline de build com `pnpm ops` -> `[2] BUILDS DO PROJETO`.
  * Ícones, splash screen e identidade oficial da Domus (tokens ouro e azul petróleo).
  * Manifesto com hash SHA-256 publicado.
* **Critérios de Aceite (DoD):**
  * O aplicativo instala e inicializa em um Windows limpo (sem exigir Node.js ou Rust instalado).
  * Tempo de inicialização (startup até o primeiro frame interativo) < 1.5s.
