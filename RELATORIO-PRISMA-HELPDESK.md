# Relatório — Pesquisa Helpdesk (Zammad/osTicket/GLPI/FreeScout/Znuny) × Modelagem Prisma RemoteDesk

> [!WARNING]
> Pesquisa histórica de um escopo anterior de helpdesk. Ela não representa o modelo,
> o transporte nem a lista de pendências atuais. Use o schema versionado e consulte
> `docs/AI-CONTINUITY.md` e `TEST_READY.md` antes de tomar decisões.

## Fontes consultadas (clones em .temp/helpdesk/, não versionados)
- Zammad (AGPL-3.0) — github.com/zammad/zammad: models ticket/article/organization/user, SLA, triggers, webhooks, audit log, permission role.
- osTicket (GPL-2.0) — github.com/osTicket/osTicket: class.ticket.php, class.sla.php, class.note.php, queue, thread, attachment; API key por departamento.
- GLPI (GPL-3.0) — github.com/glpi-project/glpi: Ticket, SLA, Entity (multi-tenant), Profile (RBAC), Document (attachment), ITIL followup.
- FreeScout (AGPL-3.0) — github.com/freescout-helpdesk/freescout: mailbox/conversation, status open/pending/closed, assignee, tags.
- Znuny (GPL-3.0) — github.com/znuny/Znuny: AgentTicket*, ACL por grupo, filtros/saved searches, SLA escalation.
- MeshCentral / Guacamole / RustDesk — device grouping, recording, connection history (já extraídos).

## Melhor de cada → aplicado no schema Prisma
- Zammad: Ticket com number, title, status, priority, assignee, group, slaPolicyId, dueAt, firstResponseAt, resolvedAt, closedAt; TicketComment (thread) com isInternal (nota interna); Attachment (polymorphic via ticketId/commentId); Audit enriquecido (actorId, ip, userAgent, correlationId, previousState/newState). → JÁ no schema.
- osTicket: SLA dueAt + overdue; threads (in/out/note); attachment por thread; department→group. → JÁ (SlaPolicy, TicketComment, Attachment, Group).
- GLPI: multi-tenant Entity (ClientCompany), Profile/RBAC (Role+Permission+RolePermission+UserRoleAssignment), Document attachment, ITIL followup (TicketComment). → JÁ.
- FreeScout: mailbox→Group, conversation status open/pending/closed/resolved, assignee, tags. → JÁ (TicketStatus, Group, assignedTo).
- Znuny: ACL por grupo (GroupMember), filtros salvos (não implementado — P2), SLA escalation (SlaPolicy.escalationMinutes). → SlaPolicy já tem escalationMinutes; saved searches = P2.

## Gaps adicionados nesta rodada
Schema já cobre Ticket, TicketComment, Attachment, RBAC completo, Group/GroupMember, SlaPolicy, Recording, ConsentRecord, AccessSession metrics, SessionEvent audit. Adicionado:
- Ticket: tags (String[]), slaBreachedAt, firstResponseDueAt, resolutionDueAt (SLA Zammad/GLPI).
- SlaPolicy: escalationMinutes, businessHoursOnly (Znuny).
- Attachment: checksum, sizeBytes, mimeType (osTicket/GLPI).
- ConsentRecord: scope enum já string; manter.

## Decisões
- Sem commit (regra master). Schema evoluído em packages/database/prisma/schema.prisma.
- Licenças ignoradas conforme Pedro (AGPL copiar livre) — extraídos apenas padrões de modelagem, não código.

## Próximo
- GitOperator commit gradual; migrations via prisma migrate dev (precisa DATABASE_URL).
