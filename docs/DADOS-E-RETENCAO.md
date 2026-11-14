# Dados e retenção — mapa técnico

Este documento descreve o comportamento atual; não define base legal nem substitui
avaliação jurídica/LGPD.

## Persistência atual

- PostgreSQL guarda contas (nome, e-mail, hash de senha e função), empresas (inclui
  CNPJ e nomes), dispositivos (hostname, sistema e chave pública), concessões,
  identidades públicas, convites/challenges com hashes, pedidos de sessão e eventos
  de auditoria. `AiAction` pode conter ator, ação, alvo, payload, IP, user-agent e ID
  de correlação. Depois da migration `20261114000000_append_only_audit`, a tabela
  ativa `ai_actions` rejeita alterações e exclusões; novos registros continuam
  permitidos.
- O desktop guarda no perfil do usuário Windows, protegido por DPAPI, identidades
  privadas, intenções de revogação e a fila/arquivo de auditoria nativa. Provas
  confirmadas ficam em `native-audit-outbox/confirmed`.
- JWT, senha do operador, frames atuais e argumentos de controle ficam somente em
  memória. A senha é retirada do campo antes da chamada. O histórico MCP mantém no
  máximo 50 metadados de comando, nunca o texto/argumentos. Frames e entradas não
  são gravados pelo fluxo nativo atual; a auditoria registra o ciclo da sessão, não
  cada tecla, clique ou conteúdo de tela.
- O WebView2 mantém caches técnicos normais no perfil local. Respostas autenticadas
  da API e requisições do cliente usam `no-store`, mas isso não remove caches já
  criados pelo runtime.
- A API não mantém arquivo ou cache geral de idempotência. Somente pedidos de sessão
  guardam chave, hash e referência da resposta no PostgreSQL, dentro da mesma
  transação. A janela de replay é de até 24 horas; o registro físico segue a política
  de retenção ainda pendente, conforme `packages/api/SESSION_REQUESTS.md`.

## Ausência de política automática

- `expiresAt`, revogações e soft delete impedem reutilização, mas não equivalem a
  exclusão física.
- Não há job aprovado de expurgo/anonymização para tabelas de auditoria, pedidos,
  desafios expirados ou arquivo DPAPI confirmado.
- Uma política futura que exija expurgo de `ai_actions` precisará de uma migration
  administrativa revisada; o processo normal da aplicação não pode contornar a
  proteção append-only.
- Backups podem preservar dados além do banco ativo e precisam entrar na mesma
  política.

## Decisões obrigatórias antes da produção

O responsável deve aprovar, por categoria: controlador/operador, finalidade e base
legal; prazo no banco, arquivo local, logs e backups; regras de bloqueio legal;
exportação, correção, anonimização e exclusão; responsáveis por solicitações de
titulares e incidentes. Também deve decidir se IP/user-agent são necessários e por
quanto tempo as provas confirmadas precisam permanecer.

Até essas decisões existirem, agentes não devem inventar prazos, apagar provas,
criar migrations destrutivas ou copiar arquivos DPAPI. Qualquer rotina de retenção
deve ser transacional, auditável, testada em restauração isolada e aprovada antes de
ser habilitada.
