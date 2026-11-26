# RemoteDesk — Handoff de documentação para o Codex (2026-11-26)

## Baseline

- Repositório: `PedroReoli/RemoteDesk`.
- Baseline publicada: `master @ 481779016ad5556326980286f1bf003c19658046`.
- Data da consolidação: 2026-11-26 (UTC).
- Comando de verificação da baseline: `git ls-remote --heads https://github.com/PedroReoli/RemoteDesk.git`.
- Os documentos originais foram escritos em 2026-11-24 e usam `master @ 27ae59517fb662352eb60adbb3d0c39c48ebc54e` como base. São planos e critérios históricos, não evidência de execução na baseline atual.

## O que este pacote é

Pacote de leitura para o Codex Pro trabalhar depois do reset de tokens. Reúne os oito documentos produzidos pelos orquestradores, preservados integralmente em `documentos-originais/`, e um resumo executivo em `01-RESUMO-EXECUTIVO.md`.

Não é aceite formal, não autoriza implementação automática e não substitui evidência executada na SHA atual.

## Ordem de leitura

1. `README.md` — como usar o pacote.
2. `00-INDEX.md` — baseline, origem e limites.
3. `01-RESUMO-EXECUTIVO.md` — o que já foi integrado e o que continua pendente.
4. `documentos-originais/GOVERNANCE.md` — regras de identidade, evidência e status.
5. Documentos do domínio necessário em `documentos-originais/`.
6. `02-MATRIZ-EVIDENCIAS.md` — comandos, SHA e lacunas de evidência.
7. `03-REGRA-DE-OURO.md` — ações que exigem decisão humana.

## Documentos incluídos

| Arquivo | Domínio | Responsável indicado no documento | SHA-256 do arquivo |
|---|---|---|---|
| `documentos-originais/BACKEND.md` | Backend/API/Dados | Desenvolvedor | `a251b28f4a71307a3d388643578685db0cddd86ad0f3704a1da13f6500b300c3` |
| `documentos-originais/GOVERNANCE.md` | Governança/Fiscal | Fiscal | `a83a70fb4fedf3e1b345a7906ee895c4b9f1489295d9a96085fc0100ca8a6db0` |
| `documentos-originais/MAD-UX-IMPL-2026-DELEGACAO.md` | Delegação visual | Maestro/Designer | `83633a93698c8e3c0847aeefafc348ef244e39c64ef2cfd43e15ed619b8b2ba4` |
| `documentos-originais/QA.md` | QA/Validação | QA | `a9b963076ccf57e6f8ed86e7907c6beef1eef140d573af1c47b31812d82feea9` |
| `documentos-originais/SECURITY.md` | Segurança | Segurança | `7cf0855e13d2a2430c1d934cfd350c5cdada6a9eeb3c5e44309470251b5db3e0` |
| `documentos-originais/UX-FRONTEND.md` | Frontend/UX | Designer | `f44b95851848ac3c8b81d77b0aadbc4cb132435176400334e4b5706a882c211b` |
| `documentos-originais/UX-REVOLUTION-QA.md` | QA visual | QA | `ef0e89b72f266402d6f486f511883a5150f027574bf0e34fb092530a6a17a305` |
| `documentos-originais/UX-REVOLUTION.md` | Revolução visual | Designer | `989c99be83c49d0e9c2994e14205cb73971cf6c27a47e10cb58cc33214543330` |

Origem: `/var/lib/openbot/OpenBot/Shared/RemoteDesk/sprints/2026-11-24/`. Os arquivos foram copiados sem alteração.

## Estado atual

- PR #13 (`mad-ux-visual-02-temp` → `master`) foi mesclado em 2026-11-25T20:56:43Z; merge commit `481779016ad5556326980286f1bf003c19658046`.
- A branch temporária foi removida do remoto após autorização humana específica.
- Não há evidência de deploy, aceite visual formal ou aprovação dos orquestradores para prontidão.
- Os planos de 2026-11-24 permanecem como fonte de requisitos; onde citam `27ae595`, devem ser lidos com a ressalva da baseline atual.

## Limites

- Nenhum item deste pacote autoriza push direto em `master`, deploy, migração, exclusão de branch, alteração de permissão ou segredo.
- Nenhum item substitui execução de gates no SHA exato entregue.
- A ausência de evidência mantém o item como pendente ou bloqueado, nunca como concluído.
