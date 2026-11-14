# Aceite do piloto Windows

Reserve dois computadores Windows autorizados e um ambiente isolado com PostgreSQL, API HTTPS e relay TLS. Designe uma pessoa para operar cada ponta. Use contas, monitores e dados de teste. Registre o commit, as versões do Windows, o instalador usado e a topologia de rede.

## Preparação

1. Gere o instalador a partir do commit escolhido com `pnpm --filter @remotedesk/desktop tauri build --bundles nsis`. Registre seu SHA-256 e instale o mesmo artefato nos dois computadores.
2. Prepare um banco vazio usando o [README](../README.md). Confirme `/readyz` com PostgreSQL ativo. Configure o [relay TLS](../packages/api/SIGNALING_RELAY.md) com certificado confiável e origem compatível com a API.
3. Crie um administrador inicial e uma conta de teste `OPERATOR` pelo [procedimento de autenticação](../packages/api/AUTH_BOOTSTRAP.md). Cadastre o host, conceda somente `VIEW` e emita um convite de uso único. Compare os fingerprints por canal autenticado independente.

## Sessão de aceite

| Cenário | Evidência esperada |
| --- | --- |
| Acesso inicial | Operador autentica, o host fica pareado e ambos confirmam a identidade da outra ponta. |
| Recusa | O host recusa o pedido ou o compartilhamento do monitor. A outra ponta não recebe tela nem controle. |
| Somente visualização | O host aprova um novo pedido, escolhe e confirma o monitor. O operador vê uma mudança feita fisicamente no host e não pode controlá-lo. |
| Controle consentido | Com concessão `CONTROL` e novo pedido aprovado, teste mouse e teclado em uma janela descartável no monitor autorizado. Confira o indicador e a ação de parada local. |
| Revogação e expiração | Repita para parada local, revogação pelo operador, retirada de concessão e expiração. Verifique que imagem e entrada cessam e que uma nova concessão não reabre o pedido antigo. |
| Perda de rede | Interrompa a rede de teste durante uma sessão autorizada. Meça o tempo até o bloqueio e confira o estado das teclas. Para religar, faça um novo pedido com consentimento explícito. |
| Auditoria | Confira eventos do pedido contra as ações executadas. Registre separadamente quais eventos da conexão e do encerramento estão disponíveis. |

Registre o tempo entre o pedido e a primeira imagem, a fluidez e o consumo de CPU e memória em ambas as pontas. Para a revogação, anote horário do comando, horário da última imagem e da última entrada observada. Procure entradas adicionais na janela descartável logo após parar. Guarde resultados e horários, mantendo credenciais e conteúdo de tela fora do relatório.

Marque cada cenário como aprovado, reprovado ou não executado, com o ambiente e a evidência correspondente. As suítes locais e a CI com PostgreSQL cobrem partes do fluxo. A aprovação do piloto exige passar os cenários com o aplicativo instalado nos dois computadores.
