# 📐 Padrões de Arquitetura & Boas Práticas — Domus RemoteDesk

Este documento compila as diretrizes de código escalável adotadas no projeto, unificando as regras de `F:\Projetos\boaspraticas` e os pareceres de auditoria de `F:\Projetos\Relatorios-AI`.

---

## 1. Princípios Fundamentais

1. **Simplicidade Primeiro:** Overengineering é defeito. Se duas soluções resolvem, adota-se a menor e mais direta.
2. **Teto de 750 Linhas por Arquivo:** Nenhum arquivo (`.ts`, `.tsx`, `.rs`, `.css`) pode ultrapassar 750 linhas de código. Ao passar de 600 linhas, planeje a divisão de responsabilidades. Validado automaticamente por `pnpm check:lines`.
3. **Uma Responsabilidade por Arquivo:** Layout, regra de negócio, estado, hooks e chamadas de rede nunca residem no mesmo componente.
4. **Primitivas Canônicas:** Um `Button`, um `Modal`, um `Toast`. Variações ocorrem por propriedades tipadas (`variant`, `tone`, `size`), não por duplicação de componentes.
5. **Evidência Acima de Opinião:** Afirmações de "funciona" ou "está rápido" exigem comandos, medições numéricas com p50/p95 ou logs de auditoria.

---

## 2. Fronteiras de Camadas no Monorepo

| Camada | Diretório | Responsabilidade | Proibições Estritas |
| :--- | :--- | :--- | :--- |
| **Desktop UI** | `apps/desktop/src/components` | Apresentação visual e disparo de eventos | Não faz `fetch`, não consome IPC diretamente |
| **Desktop Hooks**| `apps/desktop/src/hooks` | Encapsular estado reativo e ciclo de vida | Não renderiza elementos JSX |
| **Desktop Services**| `apps/desktop/src/services` | Comunicação com a API e Tauri IPC | Não armazena estado de UI |
| **Core Rust** | `apps/desktop/src-tauri` | Captura de tela, simulação de mouse/teclado | Não contém lógica de negócio ou visual |
| **Backend API** | `packages/api/src` | Autenticação, regras de negócio e auditoria | Não depende do app desktop |
| **Banco de Dados**| `packages/database` | Modelagem Prisma, migrations e dumps | Não contém endpoints HTTP |
| **Tipos Compartilhados**| `packages/shared/src` | DTOs, enums e contratos de API | Não importa código de runtime |

---

## 3. Tokens Semânticos & Design System

A interface do aplicativo desktop utiliza **TailwindCSS** estruturado com **Design Tokens canônicos da Domus** (Decisão D4):

* Fundo Geral (`--color-bg`): `#0F273F` (Azul Petróleo Institucional)
* Superfície de Cartões (`--color-surface`): `#153350`
* Elementos Elevados / Inputs (`--color-paper`): `#1B4063`
* Bordas Semânticas (`--color-border`): `#234F7A`
* Tipografia Principal (`--color-ink`): `#F7F5F4`
* Texto Secundário (`--color-muted`): `#8CA3BA`
* Destaque Comercial (`--color-accent`): `#FFDE59` (Ouro Domus)
* Texto sobre Destaque (`--color-on-accent`): `#0F273F`
* Estado de Sucesso (`--color-success`): `#10B981`
* Estado de Aviso (`--color-warning`): `#F59E0B`
* Estado de Erro (`--color-danger`): `#EF4444`
* Estado Informativo (`--color-info`): `#3B82F6`

> ⚠️ **Regra:** Cores hexadecimais soltas no código de componentes são terminantemente proibidas. Use classes utilitárias baseadas nos tokens (ex: `bg-domus-surface`, `text-domus-accent`).

---

## 4. Política de Segurança & Segredos (Decisão D6)

* Arquivos `.env`, senhas, chaves Ed25519 e dumps de banco de dados (`.dump` e `.partial`) **NUNCA são versionados no Git**.
* O versionamento mantém apenas `.env.example` com placeholders não sensíveis.
* Backups são gerados em pasta externa segura (`~/.domus_backups/remotedesk/`).
* A ponte experimental cifra envelopes entre clientes depois de handshake autenticado;
  ainda não recebeu revisão criptográfica externa nem validação física. Chaves Ed25519
  são usadas para assinatura e identificação, nunca para cifragem bruta.
