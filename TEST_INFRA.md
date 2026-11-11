# Domus RemoteDesk — E2E Testing Infrastructure (4-Tier Methodology)

This document establishes the authoritative End-to-End (E2E) and integration testing infrastructure for **Domus RemoteDesk** across native desktop (Tauri 2.0 / Rust), interactive operator canvas (React 19), backend catalog and audit APIs (Fastify + Prisma), and shared domain contracts.

---

## 1. Executive Summary & Testing Philosophy

Domus RemoteDesk is an enterprise-grade remote support application engineered for corporate helpdesk environments. Operating under strict security, privacy (LGPD), and performance constraints, the testing framework enforces an **opaque-box, requirement-driven methodology** anchored in four formal test design techniques:

1. **Category-Partition Method (TSL)**: Every input domain (coordinates, display resolutions, keyboard codes, HTTP bodies, authentication payloads) is partitioned into mutually exclusive equivalence classes.
2. **Boundary Value Analysis (BVA)**: Exhaustive boundary testing at limits (0.0 and 1.0 normalized coordinates, letterbox edge pixels, 15/30/60 FPS, empty strings, max integer ports, 9-digit machine IDs).
3. **Combinatorial / Pairwise Testing**: Matrix combination of operational modes (`host` vs `operator`), permissions (`view_only` vs `full_control`), stream codecs (`h264`, `vp8`, `vp9`), and scaling filters (`nearest`, `bilinear`, `bicubic`).
4. **Real-World Workloads & Stress Testing**: Simulation of realistic network degradation, packet loss, rapid disconnect/reconnect transitions, high-DPI scaling offsets, and concurrent audit trails.

```
       ▲
      / \     Tier 4: Real-World Scenarios (Full E2E cycles, Network jitter, Multi-tenant isolation)
     /---\
    /     \   Tier 3: Cross-Feature Combinations (Pairwise matrix, Canvas + IPC, Session + Audit)
   /-------\
  /         \ Tier 2: Boundary & Corner Cases (Letterbox/pillarbox dead bands, High-DPI, 400/404/409)
 /-----------\
/             \ Tier 1: Feature Coverage (Core UI, IPC contracts, REST routes, Domain types)
───────────────
```

---

## 2. Feature Inventory Mapping

Every feature from `PROJECT.md` is mapped to its respective test tier, target package, and verification mechanism:

| Feature ID | Feature Name | Test Tier | Primary Test Module | Contract / Interface |
|:---|:---|:---|:---|:---|
| **FEAT-001** | Multi-Monitor Display Enumeration | Tier 1, 2 | `src-tauri` / IPC tests | `list_monitors() -> Vec<DisplayInfo>` |
| **FEAT-002** | Real-Time Screen Capture Loop | Tier 1, 4 | `src-tauri` / IPC tests | `start_capture(display_id, fps, quality)` |
| **FEAT-003** | Lossy Frame Compression & Buffer Recycling | Tier 2, 4 | `src-tauri` / Encoder tests | Recycled byte buffer, JPEG encoding |
| **FEAT-004** | Mouse Input Simulation | Tier 1, 2, 3 | `src-tauri` & Coordinate mapper | `inject_mouse(MouseInputPayload)` |
| **FEAT-005** | Keyboard & ABNT2 Input Simulation | Tier 1, 2 | `src-tauri` & Viewer tests | `inject_keyboard(KeyboardInputPayload)` |
| **FEAT-006** | Tauri 2.0 IPC Command & Event Router | Tier 1, 3 | `tauriIpc` & Desktop tests | `stream:frame`, `stream:status` events |
| **FEAT-007** | Canvas Real-Time Remote Viewer | Tier 1, 2, 4 | `RemoteCanvasViewer.test.tsx` | HTML5 Canvas rendering & frame updates |
| **FEAT-008** | Aspect Ratio & Coordinate Mapping | Tier 1, 2, 3 | `useCoordinateMapper.test.ts` | Letterbox/pillarbox normalization (0.0–1.0) |
| **FEAT-009** | Operator Interactive Event Dispatcher | Tier 1, 3 | `RemoteCanvasViewer.test.tsx` | Mouse/keyboard event capture & IPC forward |
| **FEAT-010** | Domus Canonical Theme & Design Tokens | Tier 1 | `RemoteCanvasViewer.test.tsx` | Tokens: `#0F273F`, `#153350`, `#FFDE59` |
| **FEAT-011** | Machine Catalog Registration & Heartbeat | Tier 1, 2 | `devices.test.ts` | `GET /devices`, `POST /devices`, Heartbeat |
| **FEAT-012** | Multi-Tenant Device Isolation | Tier 2, 4 | `devices.test.ts` | Isolation by `clientCompanyId` |
| **FEAT-013** | Structured Append-Only Audit Log | Tier 1, 3, 4 | `sessions.test.ts` | `POST /sessions/audit`, `GET /audit` |
| **FEAT-014** | Single-Use Password & Consent Gating | Tier 1, 3 | `sessions.test.ts` & Desktop | Per-session consent & one-time tokens |
| **FEAT-015** | Automated Code Governance & Line Audit | Tier 4 | `check-lines.js` | Strict <= 750 lines/file gate |
| **FEAT-016** | Out-of-Repository Secure Database Backup | Tier 4 | `backup.js` | Dumps to `~/.domus_backups/remotedesk/` |

---

## 3. The 4-Tier Progressive Testing Architecture

### Tier 1: Feature Coverage (Core UI, IPC & REST Contracts)
Validates that every individual function, endpoint, and domain contract conforms to its functional specification:
- **T1.1 Desktop Coordinate Normalization**: Maps viewport coordinates to 0.0–1.0 range when aspect ratios match exactly.
- **T1.2 Canvas Viewer Rendering**: Mounts `<canvas>` element and verifies frame buffer drawing with valid dimensions.
- **T1.3 Status Indicator Badges**: Confirms rendering of connection states (`connected`, `reconnecting`, `ended`, `error`).
- **T1.4 Device Catalog Registration**: Validates `POST /devices` creates a machine with valid 9-digit ID and metadata.
- **T1.5 Device Querying**: Validates `GET /devices` returns list filtered by `clientCompanyId` and `isOnline`.
- **T1.6 Session Lifecycle**: Validates `POST /sessions` initializes session and `PATCH /sessions/:id/end` closes it.
- **T1.7 Append-Only Audit Logging**: Validates `POST /sessions/audit` records immutable `SessionEvent`.
- **T1.8 Shared Domain Types**: Validates type guards for `ConnectionState`, `AppMode`, `StreamConfig`, `DeviceInfo`.

### Tier 2: Boundary & Corner Cases (Resilience & Edge Conditions)
Tests extreme input values, dead bands, high-DPI factors, and HTTP validation error handling:
- **T2.1 Canvas Letterboxing**: Remote 16:9 on 1:1 canvas creates top/bottom dead bands (`insideViewport: false`).
- **T2.2 Canvas Pillarboxing**: Remote 4:3 on 16:9 canvas creates left/right dead bands (`insideViewport: false`).
- **T2.3 High-DPI Scaling**: Handles `devicePixelRatio` at 1.25, 1.5, 2.0, and 3.0 without coordinate drift.
- **T2.4 Coordinate Clamping**: Clamps out-of-bounds clicks to `[0.0, 1.0]` and suppresses dead-band IPC dispatch.
- **T2.5 API Validation 400 Bad Request**: Rejects malformed JSON, missing required fields, or non-numeric FPS.
- **T2.6 API Conflict 409**: Rejects duplicate device registration with identical 9-digit machine ID.
- **T2.7 API 404 Not Found**: Returns 404 when querying non-existent device ID or non-existent session ID.
- **T2.8 Unicode & Brazilian ABNT2**: Validates payload serialization for `ç`, `~`, `^`, `´`, and accented characters.

### Tier 3: Cross-Feature Combinations & State Synchronization
Tests pairwise interactions across disparate modules and components:
- **T3.1 Pairwise Stream Configuration Matrix**: Evaluates all valid pairs of `{ targetFps: 15|30|60 } × { codec: h264|vp8|vp9 } × { scaleFilter: nearest|bilinear|bicubic }`.
- **T3.2 Permission Gating**: Verifies `view_only` mode rejects mouse/keyboard injection while permitting frame viewing; `full_control` enables bidirectional interaction.
- **T3.3 Canvas Viewer to IPC Dispatch Pipeline**: Verifies mouse move/click on canvas triggers Tauri `inject_mouse` command with normalized coordinates.
- **T3.4 Session State to Audit Ledger Sync**: Transitioning session from `connected` to `reconnecting` appends an immutable `RECONNECTED` / `PACKET_LOSS` event.
- **T3.5 Heartbeat & Online Status Sync**: Periodic `POST /devices/:id/heartbeat` keeps machine `isOnline: true`; timeout marks `isOnline: false`.

### Tier 4: Real-World Scenarios (End-to-End Orchestration & Integrity)
Simulates realistic production workloads, network conditions, and monorepo governance:
- **T4.1 Complete Remote Support Session Cycle**:
  1. Host machine registers in catalog (`POST /devices`).
  2. Operator searches catalog by company ID (`GET /devices?clientCompanyId=...`).
  3. Session is created (`POST /sessions`).
  4. Client consent granted and logged (`POST /sessions/audit`).
  5. Operator canvas renders stream frames and dispatches input.
  6. Operator ends session (`PATCH /sessions/:id/end`).
  7. Full audit trail fetched and verified chronologically (`GET /sessions/:id/audit`).
- **T4.2 Network Jitter & Recovery Scenario**:
  Simulates 5-second packet loss: status transitions to `"reconnecting"` with "Qualidade Reduzida" banner, emits `PACKET_LOSS` audit event, recovers to `"connected"`, and emits `RECONNECTED` event without terminating session.
- **T4.3 Multi-Tenant Device Isolation Enforcement**:
  Two concurrent companies (`Company-A`, `Company-B`). Technician of `Company-A` queries devices and receives zero machines belonging to `Company-B`. Cross-tenant session initiation is rejected.
- **T4.4 High-DPI Operator Display & Coordinate Fidelity**:
  Operator with 4K display (DPR 2.0) interacts with remote 1080p desktop. Validates that sub-pixel mouse events map accurately to exact native pixels on the remote display.
- **T4.5 Monorepo Build Health & Governance Gate**:
  Validates strict zero TypeScript compilation errors across all workspace packages (`pnpm typecheck`), passes all test suites (`pnpm test`), and enforces <= 750 lines/file (`pnpm check:lines`).

---

## 4. Test Directory Layout

The automated test suites are co-located within each package according to project standards:

```
RemoteDesk/
├── apps/
│   └── desktop/
│       ├── package.json                   # devDependencies: vitest, happy-dom
│       ├── vitest.config.ts               # environment: 'happy-dom'
│       └── src/
│           └── test/
│               ├── setup.ts               # Global DOM mocks & test setup
│               ├── useCoordinateMapper.test.ts # Tiers 1-3: Coordinate & aspect ratio tests
│               └── RemoteCanvasViewer.test.tsx # Tiers 1-4: Canvas viewer & accessibility tests
├── packages/
│   ├── api/
│   │   ├── package.json                   # scripts: test: "vitest run"
│   │   └── src/
│   │       └── test/
│   │           ├── devices.test.ts        # Tiers 1-4: Machine catalog & heartbeat tests
│   │           └── sessions.test.ts       # Tiers 1-4: Session lifecycle & audit trail tests
│   ├── database/
│   │   ├── tsconfig.json                  # Database typecheck config
│   │   └── prisma/schema.prisma           # Prisma models under test
│   └── shared/
│       ├── package.json                   # scripts: test: "vitest run"
│       └── src/
│           └── test/
│               └── types.test.ts          # Tiers 1-3: Type guards, models & validators
├── TEST_INFRA.md                          # Authoritative testing framework specification
└── TEST_READY.md                          # Test readiness & coverage publication
```

---

## 5. Coverage Thresholds & Quality Gates

| Test Tier | Metric / Requirement | Target Threshold | Gate Action |
|:---|:---|:---|:---|
| **Tier 1** | Minimum tests per feature | >= 5 tests / feature | Fails build if < 5 |
| **Tier 2** | Minimum boundary/error tests | >= 5 tests / feature | Fails build if < 5 |
| **Tier 3** | Pairwise combination coverage | 100% of defined pairs | Fails build if uncovered |
| **Tier 4** | Real-world scenario coverage | >= 5 full workflows | Fails build if < 5 |
| **Governance** | Line count limit | strictly <= 750 lines/file | Fails `check:lines` |
| **Typecheck** | TypeScript diagnostics | 0 errors across monorepo | Fails `pnpm typecheck` |

---

## 6. Test Runner Commands

```bash
# Run all test suites across the monorepo
pnpm -r run test

# Run desktop test suites (Canvas Viewer & Coordinate Mapper)
pnpm --filter @remotedesk/desktop test

# Run API test suites (Machine Catalog & Session Audit)
pnpm --filter @remotedesk/api test

# Run shared domain contracts test suite
pnpm --filter @remotedesk/shared test

# Run full monorepo verification gate (Typecheck + Tests + Line check)
pnpm typecheck && pnpm -r run test && node scripts/quality/check-lines.js
```

---

## 7. Invalidation Conditions & Maintenance

The test suite flags a regression failure if any of the following occur:
1. Normalization calculation produces values `< 0.0` or `> 1.0` for valid display clicks.
2. Canvas letterbox/pillarbox clicks are not flagged with `insideViewport: false`.
3. High-DPI scaling causes cursor offset drift exceeding 0.001 normalized units.
4. Machine registration permits duplicate 9-digit IDs without `409 Conflict`.
5. Multi-tenant machine queries leak devices across different `clientCompanyId`s.
6. Session audit trail loses chronological order or omits event details.
7. Any source or test file exceeds the strict 750-line governance threshold.
