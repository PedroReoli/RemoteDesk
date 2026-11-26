# RemoteDesk — Governança, aceite e auditoria das sprints

- **ID:** `MAD-RETRY-GOV` (retomada de `MAD-DOC-GOV`; plano de governança, aceite e auditoria)
- **Projeto:** RemoteDesk
- **Repositório:** `PedroReoli/RemoteDesk`
- **Base canônica:** `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e`
- **Data do pacote documental:** 2026-11-24
- **Responsável:** Fiscal (Auditoria de Demandas)
- **Natureza:** plano de governança. Não é aprovação de código, merge, deploy, migração, permissão ou segredo.

## 1. Objetivo e contexto

Este documento define como as sprints documentais e de implementação do RemoteDesk devem ser propostas, revisadas, auditadas e encerradas. A regra central é: **nenhum item pode ser declarado pronto sem evidência atual contra a base canônica**.

Estado usado como entrada:

- `master` é a única branch final desejada, em `27ae59517fb662352eb60adbb3d0c39c48ebc54e`.
- PR #8 foi integrado; PRs #1–#7 e #9–#12 foram fechados sem merge.
- A consolidação de branches/PRs não prova qualidade, CI verde, prontidão operacional ou prontidão para produção.
- Não há baseline conclusiva de CI completa e testes no SHA atual; check runs e sucessos anteriores são históricos ou parciais.
- Não houve deploy, migração real nem alteração de permissões ou segredos nesta frente.

Classificação atual do produto: **base consolidada para a próxima rodada**, não “pronto para produção”.

## 2. Documentos de entrada e responsáveis

| Documento | Responsável | Função na auditoria | Estado observado nesta escrita |
|---|---|---|---|
| `INDEX.md` | Arquiteto/Maestro | ordem das frentes e mapa de dependências | não confirmado na pasta |
| `ARCHITECTURE.md` | Arquiteto | fronteiras, contratos e quadrantes de código | não confirmado na pasta |
| `BACKEND.md` | Desenvolvedor | sprints `BE-CI-01`…`BE-E2E-08` | presente |
| `QA.md` | QA | matriz de gates e sprints `QA-01`…`QA-09` | presente |
| `SECURITY.md` | Segurança | sprints `SEC-01`…`SEC-09` e gate de segurança | presente |
| `UX-FRONTEND.md` | Designer | sprints `UX-DS-01`…`UX-CMP-08` | presente |
| `DEVOPS.md` | DevOps | CI, build, staging, deploy, backup/rollback | não confirmado na pasta |
| `UX-REVOLUTION.md` | Designer | nova frente visual `MAD-UX-REVOL-2026` | presente |
| `UX-REVOLUTION-QA.md` | QA | testes da frente visual | presente |

A presença de um arquivo não prova que seu conteúdo foi revisado. Auditoria é feita sobre o conteúdo efetivo, não sobre a atribuição da tarefa.

## 3. Critérios de aceite para qualquer sprint

Uma sprint só entra em revisão formal quando todos os itens abaixo estiverem presentes:

1. **Identidade:** ID único, projeto, repositório, base `27ae595` ou SHA sucessor explícito.
2. **Objetivo e escopo:** problema tratado, arquivos ou ambiente alvo, limite do trabalho e fora de escopo.
3. **Dependências:** documentos, sprints, runtime, acesso e autorizações necessários.
4. **Separação de responsabilidades:** código, services, contracts/types, migrations, testes, estilos, hooks, componentes e documentação em arquivos próprios; vedado arquivo monolítico.
5. **Critério de aceite:** condições mensuráveis e observáveis. “Melhorou”, “modernizou” e “deve funcionar” não são critérios.
6. **Testes e comandos:** comandos reais ou, quando não houver comando existente, o modo de obtê-lo; exit code esperado; contagem `passed/failed/skipped`; UTC; SHA executado.
7. **Evidência mínima:** comando, horário UTC, exit code, logs ou URL de execução, artefato/hash quando aplicável e responsável pela execução.
8. **Riscos e rollback:** riscos concretos, impacto, mitigação, volta atrás e pendências.
9. **Fora de escopo respeitado:** sem código de produção nesta etapa documental; sem push, merge, deploy, migração real, permissões ou segredos.
10. **Reprodução:** outro agente deve conseguir repetir o comando com as mesmas versões e obter o mesmo resultado.

### Regra absoluta de prontidão

> Não declarar pronto, aprovado, verde ou production-ready sem CI e testes executados no SHA exato entregue, com evidência atual, exit codes e contagem de resultados. Evidência antiga, check parcial, PR fechado, plano escrito ou intenção não substituem execução atual.

## 4. Status de auditoria

| Status | Significado | Uso |
|---|---|---|
| `BLOQUEADO` | Falta evidência obrigatória, dependência não concluída, teste falhou ou autorização ausente | É o status padrão de uma sprint ainda não executada; bloqueia avanço. |
| `RESSALVAS` | Evidência principal existe, mas há dívida aceita, risco mitigado ou pendência com prazo e responsável | Pode seguir somente com aprovação explícita da ressalva. |
| `APROVADO` | Todos os critérios foram satisfeitos no SHA entregue; evidência completa e reproduzível | Somente Fiscal emite, depois da revisão de evidência. Não autoriza push/deploy por si só. |

Regras de status:

- `skipped` nunca conta como aprovação.
- `queued`, `in_progress` e check parcial não são `APROVADO`.
- Ausência de evidência é `BLOQUEADO`, não `RESSALVAS`.
- Uma ressalva sem prazo e responsável é `BLOQUEADO`.
- `APROVADO` é sempre ligado a um SHA, comando/execução e janela de tempo; não é selo permanente.

## 5. Gates de revisão

| Gate | Responsável | Entrada | Critério de passagem | Bloqueia se |
|---|---|---|---|---|
| G0 — existência e integridade do documento | Fiscal | arquivo no diretório de sprints | arquivo existe, não duplicado, seções obrigatórias e SHA correto | ausente, duplicado, corrompido ou fora da pasta |
| G1 — SPEC e escopo | Fiscal/Maestro | documento da frente | objetivo, fora de escopo, critério e dependências claros | escopo vago ou inventado |
| G2 — Arquitetura e contratos | Arquiteto | `ARCHITECTURE.md`, `INDEX.md` | fronteiras, contratos e ordem das sprints coerentes | contratos divergentes ou fronteiras ambíguas |
| G3 — QA | QA | `QA.md`, sprints de teste | matriz de gates, comandos, exit codes, contagens e UTC | gate crítico sem execução atual |
| G4 — Segurança | Segurança | `SECURITY.md` | CSP/nonce, auth/papéis, relay TLS, RustSec e superfície de rede tratados | advisory sem decisão ou teste de segurança inconclusivo |
| G5 — Backend/dados | Desenvolvedor | `BACKEND.md`, migrations, contratos | API, banco, backup/restore e rollback validados | migration sem plano de dados ou contrato quebrado |
| G6 — Frontend/UX | Designer/QA | `UX-FRONTEND.md`, `UX-REVOLUTION.md`, `UX-REVOLUTION-QA.md` | rotas, estados, acessibilidade, toasts, logs, sidebars e tutorial com evidência visual | regressão visual, rota/âncora quebrada ou critério subjetivo sem prova |
| G7 — DevOps/release | DevOps | `DEVOPS.md`, workflows, compose | build reproduzível, healthchecks, staging e runbook prontos | deploy ou migração propostos sem autorização |
| G8 — Auditoria final | Fiscal | pacote completo de evidência | todos os gates com status registrado e riscos aceitos | qualquer gate `BLOQUEADO` |

Gate não executado não é gate passado. Quando um gate depender de runtime ausente, o status correto é `BLOQUEADO` com a prova da ausência.

## 6. Evidência mínima obrigatória

Para cada sprint executada, registrar:

```text
ID da sprint:
SHA exato:
UTC de início e fim:
Comando executado:
Exit code:
Resultado: passed / failed / skipped
Contagem: passed / failed / skipped (quando aplicável):
URL ou log da execução:
Artefato e hash (quando aplicável):
Responsável:
Risco / ressalva:
Próximo passo:
```

Evidências inválidas para aprovação:

- print sem comando, SHA ou horário;
- referência a PR antigo ou branch excluída;
- check run parcial, `queued` ou de outro commit;
- “testei localmente” sem comando e resultado;
- resumo de outro agente sem log/artefato;
- plano documental apresentado como execução.

## 7. Matriz de riscos

| ID | Risco | Probabilidade | Impacto | Nível | Mitigação | Responsável |
|---|---|---|---|---|---|---|
| R-01 | CI/testes antigos tratados como prova do `27ae595` | alta | alto | crítico | reexecutar no SHA atual; registrar UTC, comando e exit code | QA/DevOps |
| R-02 | Dependências major reintroduzidas por PRs antigos | média | alto | alto | nova sprint contra `27ae595`; migration/upgrade e rollback separados | Desenvolvedor/Arquiteto |
| R-03 | Postgres 16→19 sem plano de upgrade e restauração | média | crítico | crítico | não adotar sem backup, restore testado e rollback | DevOps/Desenvolvedor |
| R-04 | Security/RustSec inconclusivo ou dívida escondida | alta | alto | crítico | separar advisory baseline de regressão; aceitação com prazo e responsável | Segurança |
| R-05 | UX “revolucionada” sem critério objetivo | alta | médio | alto | tokens, mapa de telas, antes/depois, acessibilidade e testes visuais | Designer/QA |
| R-06 | Modais reintroduzidos ou navegação/sidebars quebradas | média | médio | médio | checklist por tela e capturas antes/depois | Designer/QA |
| R-07 | Toasts e logs sem rastreabilidade ou com dados sensíveis | média | alto | alto | correlação por evento, níveis de log e revisão de segredos | Segurança/Desenvolvedor |
| R-08 | Deploy, migração ou permissão executados sem autorização | baixa | crítico | crítico | gate humano expresso; nada de externo nesta etapa | Maestro/Humano |
| R-09 | Worktrees paralelos sobrescrevendo arquivos | média | alto | alto | worktree isolado, arquivos permitidos e diff por sprint | Montadores/Maestro |
| R-10 | Documento ausente tratado como concluído | alta | médio | alto | checar existência e conteúdo antes de escrever ou reportar | Fiscal/Maestro |

Nível crítico bloqueia qualquer `APROVADO`. Nível alto exige `RESSALVAS` formal com prazo e responsável ou correção prévia.

## 8. Decisões a registrar no log de auditoria

Toda decisão relevante deve virar uma linha rastreável com ID, data UTC, responsável, motivo e evidência.

### 8.1 PRs fechados

- PR #8: integrado; registrar SHA `27ae595` e evidência do merge.
- PRs #1–#7 e #9–#12: fechados sem merge por base antiga, obsolescência ou não aprovação automática.
- Regra: não reabrir nem mesclar PR antigo sem recriar a mudança contra `27ae595` e validá-la com CI atual.
- Evidência de referência no canal: relatório DevOps `channel-result-52de08dc-ac78-48b5-ae9a-f3bee5e165f4-revision-0`.

### 8.2 Dependências major

- Inclui Node 24→26, `actions/setup-node` v7, `upload-artifact` v7, pnpm-action v6, Postgres 16→19, Tailwind 3→4, `tailwind-merge`, postcss e bibliotecas Rust.
- Cada upgrade precisa de ID próprio, motivação, compatibilidade, diff, teste no SHA atual, plano de rollback e decisão explícita.
- Upgrade descartado deve ser registrado como “descartado por obsolescência/adiamento”, não silenciosamente ignorado.

### 8.3 Migrations e dados

- Nenhuma migration real sem autorização humana expressa.
- Antes de migration: schema validado, diff revisado, seed verificado, backup e restauração testados, rollback escrito.
- Postgres 16→19 não entra como “pequena atualização”: exige plano de upgrade, compatibilidade, janelas, restauração e rollback.

### 8.4 Frontend e nova frente visual

- Rotas `/site`, `/download`, `/docs`, âncoras e nonce CSP devem ser preservados.
- `UX-FRONTEND.md` e `UX-REVOLUTION.md` são documentos distintos; não sobrescrever um com o outro.
- Toda mudança visual precisa de antes/depois, critérios de responsividade e acessibilidade, e prova de build/teste no SHA correspondente.
- A frente `MAD-UX-REVOL-2026` não autoriza implementação automática; define apenas plano e gates.

### 8.5 Modelo e retomada

- Pausa `47c5818b-9fb7-4d35-ac43-fff29f172fb6` preservou contexto e IDs.
- Retomada `91212aac-76f8-4456-809b-c684e1329128` autorizou continuar do último ponto seguro.
- Se uma frente falhar por “tool call delta is missing id or name”, reexecutar do último estado confirmado, sem duplicar arquivo nem inventar resultado.

## 9. Checklist pré-merge

Este checklist é uma barra de revisão. Marcar um item não autoriza merge; apenas registrou que o gate foi verificado.

- [ ] Documento da sprint existe no diretório correto e não duplica outro.
- [ ] ID, projeto, repo, SHA, objetivo, escopo e fora de escopo presentes.
- [ ] Dependências e autorizações necessárias listadas.
- [ ] Arquivos permitidos e separação por responsabilidade definidos.
- [ ] Critério de aceite mensurável e riscos com rollback.
- [ ] CI do SHA exato executada: lint, typecheck, build, database, API, desktop/Rust, segurança e empacotamento aplicáveis.
- [ ] Testes no HEAD executados com `passed/failed/skipped`, UTC e exit codes.
- [ ] Segurança revisada: CSP/nonce, HSTS, CORS/Tauri, auth, papéis, relay TLS e advisories.
- [ ] Contratos API ↔ desktop ↔ relay ↔ banco verificados.
- [ ] Migration e dados revisados; backup/restore/rollback quando houver mudança de schema.
- [ ] Frontend revisado: rotas, âncoras, estados, responsividade, acessibilidade e capturas antes/depois.
- [ ] Logs e toasts sem segredos e com rastreabilidade.
- [ ] Worktree isolado, `master` intacto e diff revisado.
- [ ] Autorização humana expressa obtida para qualquer ação externa.
- [ ] Fiscal registrou `APROVADO`, `RESSALVAS` ou `BLOQUEADO` com evidência.

## 10. Auditoria contínua

A cada rodada, Maestro consolida o índice de sprints; cada responsável atualiza o status da sua frente; Fiscal verifica:

1. se o documento existe e contém os campos obrigatórios;
2. se a evidência aponta para o SHA atual;
3. se os riscos têm mitigação, responsável e prazo;
4. se nenhuma frente pulou gate;
5. se nada foi marcado pronto sem CI/testes atuais.

O resultado dessa verificação deve ser publicado no canal em `Status`, `Resultado`, `Evidência`, `Riscos` e `Próximo passo`.

## 11. Status inicial deste plano

- **Status:** `APROVADO` como plano de governança documental.
- **Resultado:** regras de aceite, gates, evidências, status, riscos, responsáveis, dependências, checklist pré-merge e registro de decisões definidos.
- **Limite:** este status não aprova código, CI, produto, merge, deploy, migração ou frente de implementação. Esses itens permanecem `BLOQUEADO` até evidência atual.
- **Riscos restantes:** CI/testes no SHA atual, segurança operacional, dados/migrations, validação visual e autorizações externas.
- **Próximo passo:** Maestro manter os IDs e dependências; responsáveis concluírem os documentos faltantes; Fiscal revalidar quando o pacote estiver completo.
