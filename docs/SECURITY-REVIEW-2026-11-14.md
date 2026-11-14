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

Commits principais: `f68ceae` e `d41a328`.

## Evidência automatizada

- Desktop: 99 testes aprovados.
- API: 54 aprovados; sete PostgreSQL ignorados sem ambiente isolado.
- Rust: 96 unitários e 14 adversariais aprovados; cinco testes físicos ignorados.

## Riscos que exigem validação externa

- Sessão VIEW/CONTROL real entre dois computadores Windows, com recusa, revogação,
  perda de rede e confirmação independente dos fingerprints.
- Repetição das integrações PostgreSQL e do restore em ambiente descartável.
- Authenticode, observabilidade operacional e política LGPD para retenção/exclusão
  das provas arquivadas.
