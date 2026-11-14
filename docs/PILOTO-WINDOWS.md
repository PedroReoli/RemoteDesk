# Aceite do piloto Windows

Reserve dois computadores Windows autorizados e um ambiente isolado com PostgreSQL, API HTTPS e relay TLS. Designe uma pessoa para operar cada ponta. Use contas, monitores e dados de teste. Registre o commit, as versões do Windows, o instalador usado e a topologia de rede.

## Preparação

1. Baixe o instalador do workflow **Windows desktop** referente ao commit escolhido ou gere o instalador em `apps/desktop` com `node ./node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked`. Confira o SHA-256 e use o mesmo arquivo nos dois computadores.
2. Prepare um banco vazio usando o [README](../README.md). Confirme `/readyz` com PostgreSQL ativo. Configure o [relay TLS](../packages/api/SIGNALING_RELAY.md) com certificado confiável e origem compatível com a API.
3. Crie um administrador inicial e uma conta de teste `OPERATOR` pelo [procedimento de autenticação](../packages/api/AUTH_BOOTSTRAP.md). Cadastre o host, conceda somente `VIEW` e emita um convite de uso único. Compare os fingerprints por canal autenticado independente.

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
3. Obtenha o JWT da conta de teste em `POST /api/v1/auth/login`. Crie o pedido em `POST /api/v1/session-requests/` com o ID do dispositivo e o escopo do cenário. Guarde o ID do pedido para o relay. O desktop atual exige que o pedido seja criado pela API.
4. No host, abra **Consentimento no host**, consulte os pedidos e aceite ou recuse no diálogo Windows. Em caso de aceite, abra **Relay TLS** nas duas pontas, selecione os papéis correspondentes e informe o pedido e as chaves públicas conferidas. O operador informa também o JWT. Trabalhe dentro do prazo do pedido e das credenciais. Após expiração, obtenha novas credenciais e faça um novo pedido.
5. Com as duas pontas autenticadas e o canal cifrado confirmado, liste os monitores no host e autorize um deles no segundo diálogo Windows. No operador, abra a visualização. Habilite entrada na interface apenas no cenário `CONTROL`.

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
