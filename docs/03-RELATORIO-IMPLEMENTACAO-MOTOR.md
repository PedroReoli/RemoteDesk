# Domus RemoteDesk — Relatório histórico do motor e estado revalidado

> **Relatório histórico:** 10/11/2026. Os números e o veredito abaixo descrevem uma auditoria antiga e não comprovam homologação atual, acesso físico entre computadores ou prontidão de produção.
> **Status atual:** integração experimental; consulte `docs/PILOTO-WINDOWS.md`, `packages/api/REMOTE_SESSION_LIMITATIONS.md` e `apps/desktop/NATIVE_IO_DESKTOP.md`.
> **Repositório:** `F:\Projetos\DomusDev\Internos\RemoteDesk`  
> **Governança:** Monorepo pnpm, Tauri 2.0 (Rust), React 19, Fastify, Prisma (PostgreSQL)

---

## 1. Visão geral e alcance da evidência

O relatório de 10/11 registrou uma revisão automatizada do motor inicial. A expressão
`VICTORY CONFIRMED` usada naquela rodada foi um rótulo interno do processo multiagente,
não uma homologação do produto. Ela não prova captura física, injeção de entrada real,
aplicação instalada nem conexão entre dois computadores Windows.

O checkout atual contém:

1. captura e entrada nativas com autorização local e bloqueios fail-closed;
2. visualizador Canvas e ponte cifrada experimental entre clientes;
3. API Fastify, PostgreSQL, pareamento, concessões, pedidos e auditoria;
4. testes automatizados locais e workflows para Windows e PostgreSQL;
5. roteiro de aceite físico ainda não executado neste ambiente.

Qualquer aprovação de piloto depende dos cenários de `docs/PILOTO-WINDOWS.md` em duas
máquinas autorizadas. Produção exige ainda assinatura, infraestrutura, recuperação,
revisão de segurança e decisões de privacidade.

---

## 2. Linha do tempo histórica

```mermaid
flowchart TD
    M0["Fase 0: Survey & Discovery (3 Explorers)"] --> M1["Marco 1: Motor Rust / Tauri 2.0"]
    M0 --> E2E["Trilha de Testes E2E (60 testes Vitest)"]
    M1 --> M2["Marco 2: Canvas React 19"]
    M1 --> M3["Marco 3: API Fastify + Prisma"]
    M2 --> G1["Gate 1: Auditoria com 5 Agentes"]
    M3 --> G1
    G1 --> IT2["Iteração 2: Ajuste de Tecla Espaço & Modificadores"]
    IT2 --> G2["Gate 2 histórico: revisão de código/testes"]
    G2 --> VA["Revisão automatizada histórica"]
    VA --> NEXT["Integração segura e aceite físico pendentes"]
```

### Detalhamento por Marco:

* **Fase 0 (Survey & Feature Mining):** 3 subagentes (`spec_miner_1`, `explorer_desktop_1`, `explorer_web_backend_1`) catalogaram 16 requisitos funcionais e mapearam os contratos de IPC e governança do `RELATORIO-TIME-v2.md`.
* **Marco 1 (Motor Desktop Rust / Tauri 2.0):** Implementação da captura com `xcap::Monitor` (buffer pooling a 30-60 FPS), injeção nativa de eventos via `enigo`/Windows API e recuperação automática contra perda de contexto DXGI (telas UAC / Win+L).
* **Marco 2 (Visualizador Canvas React 19):** Criação do `RemoteCanvasViewer.tsx` com render loop via `requestAnimationFrame`, e hook `useCoordinateMapper` para mapeamento preciso de coordenadas (letterbox/pillarbox) prevenindo cliques fantasmas.
* **Marco 3 (Catálogo & Auditoria Fastify + Prisma):** Rotas `/devices` e modelos
  iniciais de sessão/auditoria. As rotas legadas `/sessions` permanecem bloqueadas;
  o fluxo ativo usa pedidos de sessão e `AiAction`. O schema não impõe imutabilidade
  do banco e, isoladamente, não estabelece conformidade LGPD.
* **Iteração 2 (Refinamento Cirúrgico):** Normalização da barra de espaço em `keyboard.rs`, liberação forçada de teclas modificadoras (`release_all_modifiers`) para que `Shift`/`Ctrl`/`Alt` nunca fiquem travadas, e eliminação de valores hexadecimais residuais.
* **Revisão histórica:** avaliou código e testes artificiais disponíveis na época.
  Não executou o fluxo instalado entre computadores e não pode ser usada como aceite.

---

## 3. Matriz de evidências revalidada em 14/11/2026

| Verificação | Evidência local | Limite da evidência |
| :--- | :--- | :--- |
| **Rust nativo** | 91 testes unitários e 14 adversariais passaram | Pixels e eventos de transporte são artificiais; não prova driver físico nas duas pontas |
| **Workspaces JS/TS** | 174 testes passaram: banco 9, shared 14, desktop 98 e API 53 | Sete testes PostgreSQL ficaram condicionais sem banco local |
| **PostgreSQL em CI** | O workflow [Database do commit `6041a8e`](https://github.com/PedroReoli/RemoteDesk/actions/runs/43557234363) terminou com sucesso em 14/11/2026, incluindo migrations, seed, bootstrap, testes PostgreSQL e backup/restauração | As mudanças não commitadas posteriores, inclusive verificações adicionais do workflow, ainda não possuem execução própria no GitHub |
| **Build Windows** | O workflow [Windows desktop do commit `6041a8e`](https://github.com/PedroReoli/RemoteDesk/actions/runs/43557234350) terminou com sucesso e publicou o artefato `remotedesk-windows-x64-test`. No checkout posterior, frontend, Rust release e NSIS foram gerados localmente; o executável abriu no Tauri/WebView2 e permaneceu responsivo na bandeja após fechar a janela | A execução remota não contém as mudanças locais posteriores. O ensaio local executou diretamente o binário, não instalou o NSIS; o artefato continua sem Authenticode e sem teste em duas máquinas |
| **Atualização Windows** | Versão/identificador consistentes, `currentUser` e downgrade bloqueado foram confirmados no NSIS gerado | O ensaio versão-base → versão superior ainda não foi executado |
| **Recuperação** | Backup e restauração isolada têm testes de falha/segredos; CI restaura um dump | Ferramentas PostgreSQL não estão instaladas neste host; recuperação real depende do ambiente |
| **Governança** | 172 arquivos verificados abaixo do teto de 750 linhas | Não representa cobertura funcional |
| **Acesso remoto real** | Não executado | É o bloqueio central para declarar prontidão de piloto |

**Veredito atual: parcial.** As suítes comprovam contratos e propriedades locais,
mas não substituem instalação, captura, controle, revogação e reconexão físicas.

---

## 4. Arquivos Entregues & Estrutura de Código

```
F:\Projetos\DomusDev\Internos\RemoteDesk/
├── apps/
│   └── desktop/
│       ├── src-tauri/
│       │   ├── src/
│       │   │   ├── capture/           # xcap screen capture & JPEG buffer recycling
│       │   │   ├── input/             # enigo mouse, keyboard ABNT2 & modifiers release
│       │   │   ├── commands/          # IPC Tauri command handlers
│       │   │   └── lib.rs             # Application runner & IPC registry
│       │   └── capabilities/          # default.json (Tauri 2 permissions)
│       └── src/
│           ├── components/            # RemoteCanvasViewer.tsx & UI primitives
│           ├── hooks/                 # useCoordinateMapper.ts & useRemoteViewer.ts
│           └── styles/globals.css     # Domus design tokens (#0F273F, #FFDE59)
├── packages/
│   ├── api/                           # Fastify routes: /devices, /sessions/audit
│   ├── database/                      # Prisma schema (AccessSession + SessionEvent)
│   └── shared/                        # Shared DTOs, types, ConnectionState
└── scripts/
    └── ops.js                         # Unified interactive CLI (pnpm ops)
```

---

## 5. Próximos Passos (Transição para Produção)

1. **Infraestrutura do piloto:** Não implantar o Compose legado com `hbbs`/`hbbr`. Provisionar PostgreSQL 16, API HTTPS e o relay TLS da própria API conforme `README.md`, `packages/api/SIGNALING_RELAY.md` e `docs/PILOTO-WINDOWS.md`.
2. **Banco isolado:** Validar backup e restauração, revisar as migrations e só então
   aplicar `prisma migrate deploy` no banco descartável do piloto. Banco existente ou
   produção exige autorização, backup revisado e plano de rollback próprios.
3. **Instalador do piloto:** Assinar o NSIS com certificado Authenticode e conferir o
   SHA-256 do mesmo artefato nas duas máquinas autorizadas.
4. **Aceite físico:** Executar consentimento, VIEW, CONTROL, recusa, expiração,
   revogação, perda de rede e reconexão conforme `docs/PILOTO-WINDOWS.md`.
5. **Produção:** Fechar proxy/firewall/monitoramento, rotação de segredos, recuperação,
   riscos residuais de entrada nativa e decisões de retenção/exclusão antes de promover.
