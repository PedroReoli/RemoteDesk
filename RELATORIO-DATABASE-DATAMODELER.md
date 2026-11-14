# Relatório DataModeler — packages/database (RemoteDesk)

> [!WARNING]
> Registro histórico anterior às migrations e aos testes atuais. Não o use como
> inventário vigente. Confirme o schema versionado e consulte
> `docs/AI-CONTINUITY.md` e `TEST_READY.md`.

## Escopo analisado
- `packages/database/prisma/schema.prisma` (360 linhas, Prisma 6.4)
- `packages/database/src/index.ts`, `scripts/backup.js`, `package.json`, `tsconfig.json`
- Skills: `modelar-db`, `postgres-supabase` (.Reoli-AI)
- Estado: sem migrations, sem seed, sem RLS, sem policies.

## Resumo de blockers

### S1 (bloqueadores críticos)
1. **Sem migrations versionadas** — pasta `prisma/migrations` inexistente; único artefato é `schema.prisma`. Risco: deploy não reproduzível, sem histórico/rollback. Produção exige `prisma migrate deploy` com backup testado.
2. **Sem seed** — `prisma db seed` não configurado; RBAC (Role/Permission) e SlaPolicy precisam bootstrap. v7 não roda seed automático em reset.
3. **Prisma 7 incompatível com schema atual** — `datasource.url` não suportado em schema; requer `prisma.config.ts` ou adapter. Se upgrade para v7, quebra `npx prisma validate/format`.
4. **`src/index.ts` singleton quebrado** — bloco `if (NODE_ENV !== production)` vazio; `globalForPrisma.prisma` nunca atribuído → nova instância por import em dev (vazamento de conexões). Exporta `PrismaClient` mas não instancia corretamente em prod (usa `new` direto, sem singleton).
5. **RLS ausente** — skill postgres-supabase exige RLS em toda tabela exposta; nenhuma policy/grant. Qualquer cliente com anon key teria acesso total se exposto.
6. **FK `AccessSession.ticketId -> Ticket`** com `onDelete: SetNull` mas Ticket referencia Device/Company; ordem de criação de migrations pode falhar por ciclos (Ticket.deviceId, AccessSession.ticketId). Verificar ordem.

### S2 (importantes)
7. **Índices faltantes em FKs**: `Ticket.clientCompanyId`, `Ticket.creatorId`, `Ticket.assigneeId`, `Ticket.slaPolicyId`, `AccessSession.deviceId/operatorId/ticketId`, `Recording.sessionId`, `Attachment.ticketId/sessionId`, `UserRoleAssignment.*`, `RolePermission.*`, `GroupMember.*`, `Device.clientCompanyId` (tem), `ConsentRecord.sessionId` (tem). Postgres não indexa FK automaticamente → locks em DELETE/UPDATE pai.
8. **Unicidade tenant-scoped** ausente: `Device.hostname` não unique por empresa; `Ticket.number` global autoincrement (ok) mas sem escopo tenant.
9. **Soft delete inconsistente**: `deletedAt` em User/ClientCompany/Device mas queries não filtram; sem partial index `WHERE deletedAt IS NULL`.
10. **Timestamps mistos**: `startedAt @default(now())` mas `grantedAt` etc. ok; `Recording.startedAt` nullable sem default.
11. **BigInt em métricas** sem índice; agregações por sessão ok.
12. **`publicKeyEd25519` String sem unique** — risco de duplicação de device key.
13. **ConsentRecord.grantedBy String (sem FK User)** — integridade referencial fraca para LGPD.
14. **TicketComment.authorId sem FK User** — idem.
15. **Attachment sem storage checksum obrigatório** (`checksum String?` nullable) — integridade de arquivo.
16. **SlaPolicy.firstResponseMin/resolutionMin Int sem check >= 0**.
17. **Enum SessionStatus inclui REJECTED mas sem timestamp de rejeição**.

### S3 (melhorias)
18. Adicionar `@@index` compostos para queries frequentes: tickets por company+status, sessions por operator+status.
19. Usar `@db.VarChar`/constraints de tamanho em strings livres (title, description).
20. Adicionar `updatedAt` em SessionEvent? imutável ok.
21. `GroupMember`/`RolePermission` sem `createdAt`.
22. Backup script usa `pg_dump` sem `--format=custom`/compression; destino fora do repo ok.
23. Tipos exportados em `src/index.ts` incompletos (faltam Ticket, Device, etc.).
24. Sem `prisma.config.ts` para v7.

## Recomendações (ordem)
1. Corrigir singleton em `src/index.ts`.
2. Criar `prisma/migrations` baseline (`prisma migrate dev --name init`) em ambiente descartável.
3. Adicionar índices FK + partial indexes soft-delete.
4. Implementar RLS + policies por papel (anon/authenticated/service) conforme matriz.
5. Criar seed idempotente (roles, permissions, sla default).
6. Decidir versão Prisma (manter 6.x ou migrar config para 7).
7. Validar com `prisma validate`, `EXPLAIN` em ambiente seguro.

## Arquivos de referência
- schema: `packages/database/prisma/schema.prisma`
- skills: `.Reoli-AI/.agents/skills/database/{modelar-db,postgres-supabase}/SKILL.md`
- dump existente: `~/.domus_backups/remotedesk/remotedesk-dump-*.sql`
