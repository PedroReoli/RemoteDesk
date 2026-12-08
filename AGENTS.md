# Instruções para agentes

Leia `docs/AI-CONTINUITY.md`, `README.md` e a documentação da área alterada antes
de trabalhar. O checkout e os testes atuais são a fonte de verdade; relatórios
históricos não substituem verificação.

## Regras obrigatórias

- Preserve alterações existentes. Não use `git clean`, `reset`, `checkout`,
  `rebase`, `stash` ou exclusões sem autorização específica.
- Use Conventional Commits e faça commits pequenos e coerentes depois de validar
  cada incremento. Faça push dos commits validados para o remoto oficial ao
  concluir cada entrega. O proprietário autoriza essa rotina. Pule o push
  quando o usuário pedir explicitamente e nunca use force push nessa rotina.
- Ao preparar um novo instalador, incremente a versão antes de compilar. Use
  `pnpm bump:patch` por padrão, respeite o incremento pedido pelo usuário e
  confirme a consistência com `pnpm check:versions`. Reinstalar um artefato já
  gerado conserva a versão desse artefato.
- Todo pedido de build ou de nova versão do RemoteDesk para teste inclui
  instalar o NSIS verificado neste Windows e publicar a API e o instalador
  assinado na VPS oficial pelos scripts de operações do projeto. O proprietário
  concede autorização permanente para essa rotina. Pule uma etapa somente se
  o usuário pedir explicitamente para não instalar ou não publicar.
  Confirme a versão local, `/readyz`, as versões no Swagger e em
  `/download/info` e o SHA-256 do download público. Use terminal e HTTP,
  sem Computer Use, e mantenha o GitHub Actions desativado. Outros deploys
  exigem autorização.
- Nunca trate mocks, dois processos locais, build verde ou sinalização pronta como
  prova de acesso remoto real.
- Captura e entrada exigem pedido válido, identidade conferida, consentimento humano
  local, canal cifrado e lease nativa. Mantenha o comportamento fail-closed.
- Não exponha JWTs, senhas, convites, chaves privadas, arquivos DPAPI ou URLs com
  credenciais em logs, commits, testes ou documentação.
- Não execute migrations destrutivas nem altere bancos existentes sem revisão e
  autorização. Testes PostgreSQL devem usar banco isolado.
- Preserve acessibilidade, foco visível e movimento reduzido. A interface usa os
  componentes em `apps/desktop/src/components/ui` e tokens de `globals.css`.
- Antes de afirmar prontidão, diferencie evidência local, CI, aplicativo instalado e
  teste físico entre dois computadores Windows.

## Verificação mínima

Execute somente o que for proporcional à mudança. Para alterações integradas:

```powershell
pnpm check:versions
pnpm check:lines
pnpm --filter @remotedesk/desktop typecheck
pnpm --filter @remotedesk/desktop test
pnpm --filter @remotedesk/desktop build
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib -- --test-threads=1
cargo +1.99.1 test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --test adversarial_verification -- --test-threads=1
git diff --check
```

Testes físicos `ignored` só podem ser executados explicitamente em host autorizado e
ocioso. Consulte `apps/desktop/NATIVE_IO_DESKTOP.md`.

## Regras
Leia primeiro `.agents/rules/RULES-ROUTER.json`; carregue apenas as regras indicadas para a tarefa.
## Skills
Leia primeiro `.agents/SKILLS-ROUTER.json`; carregue apenas as skills indicadas e as memórias necessárias em `.agents/memory/`.
