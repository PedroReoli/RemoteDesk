# Continuidade para futuras IAs

Atualizado em 14/11/2026. Este arquivo é um mapa curto; confirme tudo no checkout.

## Estado comprovado

- Candidato local `0.1.1`, com manifests consistentes e NSIS `currentUser` sem
  downgrade. O instalador continua sem Authenticode.
- Upgrade local autorizado de `0.1.0` para `0.1.1` passou com código zero. Registro e
  binário instalado mostraram `0.1.1`; 197 arquivos locais mantiveram o mesmo digest.
- Interface reconstruída no padrão shadcn/ui com Radix, CVA, Tailwind e Lucide. O
  shell, linha de confiança e todas as áreas principais foram inspecionados no
  binário release e no aplicativo instalado.
- Frontend: 98 testes, typecheck e build aprovados após o redesign.
- Rust: suíte normal mais recente com 94 aprovados e cinco testes físicos opt-in
  ignorados. Os cinco foram executados individualmente neste Windows e passaram.
- API/banco/desktop integrados tiveram 175 testes JS/TS aprovados na rodada anterior;
  sete testes PostgreSQL dependem de ambiente isolado e precisam ser repetidos após
  mudanças relevantes.
- CI remota verde conhecida refere-se ao commit-base anterior, não ao worktree atual.

## Evidência física local

Há prova local de captura física, JPEG/assembler, frame cifrado por TLS local,
movimento no-op e clique/digitação confinados a uma janela descartável. Isso não é
prova de sessão remota entre computadores. Veja `apps/desktop/NATIVE_IO_DESKTOP.md`
e `docs/DESEMPENHO-WINDOWS.md`.

## O que falta para produção

1. Executar o roteiro de `docs/PILOTO-WINDOWS.md` em dois computadores Windows
   autorizados, com pessoas nas duas pontas.
2. Implantar API HTTPS, PostgreSQL e relay TLS em ambiente isolado e repetir
   migrations, backup/restauração, preflight e testes condicionais.
3. Validar VIEW e CONTROL instalados: consentimento, recusa, expiração, revogação,
   perda de rede, reconexão e ausência de entrada posterior à parada.
4. Fazer revisão final de segurança sem falha crítica aberta.
5. Assinar binário e instalador com Authenticode e definir o processo de release.
6. Fechar decisões de LGPD sobre controlador, finalidade, retenção e exclusão.
7. Medir latência, fluidez, CPU e memória durante uma sessão remota real.

## Próxima ação recomendada

Prepare o ambiente isolado e uma segunda máquina. Execute primeiro o preflight
somente leitura; não tente contornar blockers:

```powershell
pnpm install --frozen-lockfile
pnpm check:versions
node --env-file="C:\caminho-seguro\remotedesk.env" scripts/ops/pilot-preflight.js
```

Registre commit, hashes, versões do Windows e topologia sem incluir credenciais ou
conteúdo de tela. O veredito atual continua **parcial**, não pronto para produção.
