# Aceite do piloto Windows

O candidato com suporte por código usa a jornada de `SUPORTE-SIMPLIFICADO.md` como
alternativa ao provisionamento e à conexão legados descritos abaixo. A nova API e
migration devem estar publicadas primeiro. Conta autenticada continua obrigatória
para o prestador; quem recebe suporte gera um código sem conta. Aprovação local,
conferência de identidade, monitor autorizado, parada e todos os cenários de aceite
deste documento continuam obrigatórios nas duas jornadas.

Reserve dois computadores Windows autorizados e um ambiente isolado com PostgreSQL, API HTTPS e relay TLS. Designe uma pessoa para operar cada ponta. Use contas, monitores e dados de teste. Registre o commit, as versões do Windows, o instalador usado e a topologia de rede.

## Preparação

Antes de iniciar serviços, carregue as variáveis do ambiente isolado no processo e
execute o preflight somente leitura. Com Node 24, um arquivo externo ao Git pode ser
usado sem imprimir seus valores:

```powershell
node --env-file="C:\caminho-seguro\remotedesk.env" scripts/ops/pilot-preflight.js
```

Zero bloqueios é pré-requisito técnico, não aprovação do piloto. Avisos sobre
worktree, assinatura e ambiente precisam ser registrados e resolvidos ou aceitos
explicitamente antes da sessão. O preflight também valida a correspondência e a
validade do par certificado/chave TLS, a `DATABASE_URL` não interativa, as ferramentas PostgreSQL de
backup/restauração, a origem `http://tauri.localhost`, o bind IPv4 protegido do
relay e o estado Authenticode do instalador sem imprimir segredos.

1. Baixe o instalador do workflow **Windows desktop** referente ao commit escolhido ou gere o instalador em `apps/desktop` com `node ./node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked`. Confira o SHA-256 e use o mesmo arquivo nos dois computadores.
2. Prepare um banco vazio usando o [README](../README.md). Confirme `/readyz` com PostgreSQL ativo. Configure o [relay TLS](../packages/api/SIGNALING_RELAY.md) com certificado confiável e origem compatível com a API.
3. Crie um administrador inicial e uma conta de teste `OPERATOR` pelo [procedimento de autenticação](../packages/api/AUTH_BOOTSTRAP.md). Cadastre o host, conceda somente `VIEW` e emita um convite de uso único. Compare os fingerprints por canal autenticado independente.
4. Depois do bootstrap, gere um dump com `backup.js` e execute o ensaio descrito em
   [Backup e restauração](../README.md#backup-e-restauração) usando um banco novo
   `remotedesk_restore_*`. Registre somente o nome do artefato, SHA-256, resultado e
   horário; não copie credenciais para o relatório. Falha no ensaio bloqueia o piloto.
5. Para atualizar uma instalação já usada no piloto, siga o
   [ensaio de atualização Windows](ATUALIZACAO-WINDOWS.md). Instalação limpa e
   atualização são critérios separados.

### Verificar o instalador da CI

Na execução concluída com sucesso para o commit escolhido, baixe o artefato `remotedesk-windows-x64-test` e extraia os arquivos. No diretório extraído, confira o instalador no PowerShell.

```powershell
$installers = @(Get-ChildItem -Filter '*-setup.exe' -File)
if ($installers.Count -ne 1) { throw 'Esperado um único instalador NSIS' }
$installer = $installers[0]
$manifest = (Get-Content -LiteralPath SHA256SUMS.txt -Raw).Trim() -split '  ', 2
$hash = (Get-FileHash -LiteralPath $installer.FullName -Algorithm SHA256).Hash
if ($manifest.Count -ne 2 -or $manifest[1] -cne $installer.Name -or $manifest[0] -ine $hash) {
    throw 'Instalador diverge do manifesto'
}
Get-AuthenticodeSignature -LiteralPath $installer.FullName | Select-Object Status
```

Registre o commit, a execução da CI, o SHA-256 e o estado da assinatura. O manifesto conferido junto ao artefato ajuda a detectar divergências de arquivo. A identidade do publicador exige uma assinatura Authenticode válida. A CI atual produz um instalador de teste sem assinatura, para uso no ambiente Windows autorizado do piloto.


## Conectar as duas pontas

1. Na máquina atendida, abra **Pareamento**, prepare a identidade local e compare a chave e o fingerprint com o administrador. No ambiente isolado, use a documentação interativa da API para cadastrar o dispositivo (`POST /api/v1/devices/`), conceder acesso (`POST /api/v1/device-access/grant`) e emitir o convite (`POST /api/v1/agent-pairing/invitations`). Use a conta administrativa para essas operações e preencha o cadastro com dados de teste.
2. Entregue o convite ao responsável pelo host por canal privado. No desktop, aceite-o e confirme o vínculo no diálogo Windows. No computador do operador, registre a chave na aba **Identidade do operador**. Compare as chaves públicas e fingerprints das duas pontas por um canal autenticado independente.
3. No computador do operador, abra **Dispositivos**, informe a URL da API e entre com a conta de teste. Selecione o computador, escolha `VIEW` ou `CONTROL` e use **Solicitar consentimento**. O desktop cria o pedido com chave idempotente e mantém o JWT somente em memória. Guarde o ID mostrado para conferir o mesmo pedido nas duas pontas.
4. No host, abra **Consentimento no host**, consulte os pedidos e aceite ou recuse no diálogo Windows. No operador, use **Atualizar decisão**; **Continuar para Relay TLS** só fica disponível depois de a API confirmar `APPROVED`. Abra **Relay TLS** no host, selecione os papéis correspondentes e informe as chaves públicas conferidas. Não há campo manual de JWT no operador. O operador pode usar **Revogar pedido** enquanto ele estiver pendente ou aprovado. Trabalhe dentro do prazo do pedido e das credenciais. No vencimento do JWT, o desktop remove a credencial e tenta fechar o canal; se a limpeza nativa não for confirmada, use a parada pela bandeja. Depois, autentique-se novamente e faça um novo pedido.
5. Com as duas pontas autenticadas e o canal cifrado confirmado, liste os monitores no host e autorize um deles no segundo diálogo Windows. No operador, abra a visualização. Habilite entrada na interface apenas no cenário `CONTROL`.

## Sessão de aceite

| Cenário | Evidência esperada |
| --- | --- |
| Acesso inicial | Operador autentica, o host fica pareado e ambos confirmam a identidade da outra ponta. |
| Recusa | O host recusa o pedido ou o compartilhamento do monitor. A outra ponta não recebe tela nem controle. |
| Somente visualização | O host aprova um novo pedido, escolhe e confirma o monitor. O operador vê uma mudança feita fisicamente no host e não pode controlá-lo. |
| Controle consentido | Com concessão `CONTROL` e novo pedido aprovado, teste mouse e teclado em uma janela descartável no monitor autorizado. Confira o indicador e a ação de parada local. |
| Revogação e expiração | Repita para parada local, **Revogar pedido na API** na tela do relay, retirada de concessão e expiração. Confirme também que, depois de `expiresAt`, o desktop remove **Continuar para Relay TLS** sem depender de nova consulta. Verifique que imagem e entrada cessam e que uma nova concessão não reabre o pedido antigo. |
| Perda de rede | Interrompa a rede de teste durante uma sessão autorizada. Meça o tempo até o bloqueio e confira o estado das teclas. Para religar, faça um novo pedido com consentimento explícito. |
| Auditoria | Confira eventos do pedido contra as ações executadas. Registre separadamente quais eventos da conexão e do encerramento estão disponíveis. |

Registre o tempo entre o pedido e a primeira imagem, a fluidez e o consumo de CPU e memória em ambas as pontas. Para a revogação, anote horário do comando, horário da última imagem e da última entrada observada. Procure entradas adicionais na janela descartável logo após parar. Guarde resultados e horários, mantendo credenciais e conteúdo de tela fora do relatório. Use a metodologia e compare com o baseline limitado em [Evidência de desempenho no Windows](DESEMPENHO-WINDOWS.md), sem confundir inicialização local com desempenho remoto.

Marque cada cenário como aprovado, reprovado ou não executado, com o ambiente e a evidência correspondente. As suítes locais e a CI com PostgreSQL cobrem partes do fluxo. A aprovação do piloto exige passar os cenários com o aplicativo instalado nos dois computadores.
