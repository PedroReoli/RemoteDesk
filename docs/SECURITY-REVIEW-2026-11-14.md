# Revisão de segurança — 14/11/2026

Mapa curto para continuidade. Confirme o código e os testes no checkout atual.

## Achados corrigidos

- **P1 — IO antes da auditoria central:** `start_native_session` só inicia o worker
  depois de a API confirmar `MEDIA_STARTED`. Falhas mantêm a obrigação DPAPI para
  reconciliação sem ativar captura ou entrada.
- **P2 — troca de identidade com obrigação pendente:** autenticar, parear outra
  identidade ou limpar a identidade é bloqueado quando isso abandonaria auditoria
  não confirmada.
- **P2 — exaustão em 4.096 sessões:** provas confirmadas são movidas, sem exclusão,
  para `native-audit-outbox/confirmed`. A confirmação é movida primeiro; uma queda
  intermediária conserva o registro na fila ativa e permite reconciliação segura.
- **Eventos/cache:** históricos MCP mantêm apenas metadados, no máximo 50 ações, e
  são limpos na troca de dispositivo. Respostas atrasadas do host anterior são
  descartadas. Requisições do desktop e respostas `/api/v1/*` usam `no-store`.
- **Dependências/JWT:** `@fastify/jwt` foi atualizado para a linha 10.2.x
  (`fast-jwt` 6.3.6), Zod não utilizado foi removido, verificação ficou limitada a
  HS256 sem cache de claims e produção exige segredo com pelo menos 32 caracteres.
  `pnpm audit --prod --audit-level high` terminou sem vulnerabilidades conhecidas.
- **Supply chain da CI:** o pin truncado de `actions/setup-node` no workflow de
  banco foi corrigido; o gate de versões rejeita actions remotas sem SHA completo.
- **Qualidade e dependências de teste:** scripts de lint simulados foram substituídos
  por ESLint real, com zero warnings e `no-explicit-any` no código TypeScript de
  produção. Vitest, Happy DOM e `minimatch` foram atualizados; a auditoria completa
  termina sem vulnerabilidades conhecidas.
- **Qualidade nativa:** Rustfmt e Clippy para todos os targets passam com warnings
  tratados como erro e foram adicionados à CI Windows. A auditoria RustSec permanece
  no workflow de segurança; `cargo-audit` não está instalado neste Windows local.
- **Privilégios do WebView:** `core:default` e emissão de eventos foram removidos da
  capability. O frontend recebe somente `core:event:allow-listen` e
  `core:event:allow-unlisten`; um gate valida essa lista e a CSP na CI Windows.
- **CSP de produção:** estilos inline, avaliação dinâmica e WebSocket são proibidos.
  A exceção de estilo e o WebSocket do Vite existem apenas em `devCsp`. A dependência
  Radix Dialog sem consumidor e seus 23 pacotes transitivos foram removidos.
- **Imutabilidade da auditoria ativa:** a migration
  `20261114000000_append_only_audit` adiciona um trigger que rejeita `UPDATE` e
  `DELETE` em `ai_actions`; a CI PostgreSQL verifica mutação, exclusão e preservação
  do registro original.

Commits principais: `f68ceae`, `d41a328`, `079aa7e`, `b7a7c68`, `e00df80` e
`0269cc8`.
Fronteiras do relay e identidade também foram estreitadas sem `any` em `027b48f`.

## Evidência automatizada

- Desktop: 87 testes aprovados; protótipos inacessíveis e seus 12 testes foram
  removidos, preservando os testes do cliente MCP fail-closed.
- API: 61 aprovados; oito PostgreSQL ignorados sem ambiente isolado.
- Rust: 100 unitários e 14 adversariais aprovados; cinco testes físicos ignorados.

## Riscos que exigem validação externa

- Sessão VIEW/CONTROL real entre dois computadores Windows, com recusa, revogação,
  perda de rede e confirmação independente dos fingerprints.
- Repetição das integrações PostgreSQL e do restore em ambiente descartável.
- Authenticode, coleta/alertas operacionais externos e política LGPD para
  retenção/exclusão das provas arquivadas. A API já valida configuração e o relay
  emite eventos estruturados mínimos conforme `packages/api/OPERATIONS.md`.
