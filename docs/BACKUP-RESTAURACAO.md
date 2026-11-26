# Ensaio de backup e restauração

O responsável pela execução é DevOps. QA e Segurança revisam a evidência antes
de qualquer troca de destino. Faça o ensaio em um cluster descartável com
PostgreSQL 16, dados de teste e utilitários `pg_dump`, `pg_restore`, `createdb` e
`psql` compatíveis. Separe o banco de origem do banco de recuperação e use
somente um dump de origem confiável. Uma restauração executa SQL do arquivo.

## Backup

1. Confirme o banco de origem, a versão do servidor e a versão de `pg_dump`.
   Antes de uma mudança operacional, registre o ponto de recuperação e a janela
   de escrita. Obtenha autorização específica para qualquer ação fora do ensaio.
2. Injete `DATABASE_URL` no ambiente e execute
   `node packages/database/scripts/backup.js`. O script imprime o caminho do
   dump final. Registre tamanho, UTC e SHA-256 em um local de acesso restrito.
3. Preserve o dump fora do Git. Arquivos `.partial` devem ficar isolados para
   investigação. Certificados TLS e segredos da API requerem backup separado.

## Restauração e verificação

1. Configure `PGHOST`, `PGPORT`, `PGUSER` e `PGPASSWORD` para o cluster de
   teste. A conta precisa poder criar banco no cluster escolhido. Defina
   `RESTORE_DUMP_FILE` e um nome novo `remotedesk_restore_*` em
   `RESTORE_DATABASE_NAME`. O banco de manutenção padrão é `postgres`.
2. Compare o SHA-256 com a evidência registrada. Execute
   `node packages/database/scripts/verify-restore.js`. Ele exige arquivo custom
   legível, cria um banco novo a partir de `template0` e restaura em transação
   única, sem herdar proprietários ou ACLs da origem.
3. Compare o manifesto de migrations concluídas e os seus checksums entre
   origem e destino. Confira registros de teste representativos, incluindo
   a conta de fixture com papel `OPERATOR`. Para validar o candidato, repita
   o teste de prontidão e os fluxos aplicáveis em ambiente isolado.
4. Registre SHA do código, resultados, contagens, duração e o hash do dump.
   Mantenha credenciais, conteúdo do dump e linhas de usuário fora da evidência.

## Decisão e abort

Interrompa diante de hash divergente, falha de ferramenta, banco existente,
schema inesperado ou registros ausentes. Preserve a origem, o dump e o banco
isolado para inspeção. Use um nome novo em uma nova tentativa. A presença de um
banco restaurado após falha é insuficiente para promovê-lo.

Para uma mudança futura de ambiente real, DevOps precisa confirmar com o
responsável pelo serviço a janela de escrita e o ponto de recuperação. Se o
candidato falhar, mantenha o serviço na origem enquanto ela continuar válida.
Se houver escritas no destino, pause a troca e reconcilie as diferenças antes
de apontar clientes de volta. Qualquer promoção, reversão de conexão ou descarte
de dados em ambiente real exige decisão explícita e revisão da compatibilidade
com a versão da API. Execute as verificações de prontidão após a troca e
verifique os registros de referência.

## Ensaio de upgrade antes da liberação

Em um cluster local descartável, forneça `REMOTEDESK_UPGRADE_DATABASE_URL` com
porta explícita e destino novo `remotedesk_upgrade_validation` em `127.0.0.1`.
Execute `node packages/database/scripts/verify-upgrade.mjs` com `createdb` e
`psql` no PATH e a CLI Prisma do workspace instalada. O script cria o banco,
aplica as migrations anteriores aos códigos de suporte e insere registros de
teste. Em seguida aplica o restante, compara dados e checksums, verifica o
schema e confirma que reaplicar as migrations não altera o resultado. Preserve
o banco descartável para inspeção e confirme o destino antes de qualquer
operação posterior.
