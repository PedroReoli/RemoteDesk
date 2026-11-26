# Atualização segura do aplicativo Windows

O projeto gera um instalador NSIS manual. O aplicativo consulta metadados de
atualização e só oferece o link `/download` do servidor configurado para uma versão
mais recente acompanhada de SHA-256 válido. A interface exibe o checksum para
conferência. O aplicativo não baixa nem executa instaladores por IPC.
Habilitar o updater exige endpoint HTTPS, chave pública de atualização, artefatos
assinados, política de release e teste de recuperação; esses valores não devem ser
inventados nem adicionados ao repositório.

## Invariantes do instalador

- O identificador deve permanecer `com.domus.remotedesk`.
- Todos os manifests usam a mesma versão SemVer.
- O NSIS instala por usuário (`currentUser`), como o aplicativo que protege chaves
  com DPAPI vinculada ao usuário Windows.
- Downgrades são bloqueados. Um rollback deve ser entregue como nova versão hotfix
  revisada; não reutilize silenciosamente um instalador mais antigo.
- O binário e o instalador de produção precisam de Authenticode válido. SHA-256
  identifica bytes, mas não substitui a identidade do publicador.

Execute `pnpm check:versions` antes do build. A CI também aplica essa verificação.

## Candidato assinado na CI

O workflow **Windows desktop** mantém pushes e pull requests como builds de teste
explicitamente não assinados. Para gerar um candidato assinado, execute manualmente
o workflow com `require_signed: true` e configure no repositório:

- secrets `WINDOWS_SIGNING_PFX_BASE64` e `WINDOWS_SIGNING_PFX_PASSWORD`;
- variable `WINDOWS_SIGNING_SUBJECT` com o Subject exato do certificado;
- variable `WINDOWS_TIMESTAMP_URL` com endpoint HTTPS;
- variable opcional `WINDOWS_TIMESTAMP_MODE`, `rfc3161` (padrão) ou
  `authenticode`.

O PFX é importado sem permitir exportação, o Tauri recebe apenas o thumbprint e a
configuração temporária, e o material efêmero é removido ao final. A execução falha
se o certificado não tiver chave privada e EKU de code signing, estiver fora da
validade ou tiver outro Subject. Antes do upload, executável e NSIS precisam ter
assinatura `Valid`, o publicador exato e timestamp; o artefato inclui
`SIGNING-STATUS.txt` e `SHA256SUMS.txt`. A CI não cria release nem publica em
produção automaticamente.

## Ensaio obrigatório de upgrade

Use somente computadores e contas Windows autorizados, com dados de teste:

1. Instale a versão-base assinada por usuário e registre versão, SHA-256 e estado
   Authenticode. Não exporte chaves privadas nem arquivos DPAPI.
2. Faça pareamento e registre apenas os fingerprints públicos esperados. Crie um
   pedido de teste, encerre canal e IO e confirme na bandeja que não há sessão.
3. Gere backup do banco e demonstre restauração isolada conforme o README.
4. Gere uma versão SemVer superior com o mesmo identificador e modo `currentUser`.
   Confira assinatura e hash antes de executar o instalador com o mesmo usuário.
5. Confirme que existe apenas uma instalação, que o aplicativo abre, que a versão
   mudou e que não iniciou canal, captura ou controle automaticamente.
6. Verifique o estado das identidades e bloqueios locais. Se qualquer identidade
   desaparecer ou divergir, revogue o vínculo no servidor e faça novo pareamento;
   não tente copiar ou reconstruir material privado.
7. Repita VIEW e CONTROL com novo pedido e novo consentimento. Teste recusa,
   revogação, perda de rede e saída segura depois do upgrade.
8. Registre aprovado/reprovado e evidências sem tela privada ou credenciais.

## Evidência local do instalador atual

Em 14/11/2026, o NSIS `0.1.0` de SHA-256
`72B744C0123E6474523A3D7C25C15DA03F242825578A860FA584B3AAA5BACEFE` foi instalado
silenciosamente, com código de saída zero, em uma conta Windows autorizada que não
possuía instalação registrada. O registro HKCU passou a apontar para
`AppData\Local\Domus RemoteDesk`, com versão `0.1.0`. O manifesto SHA-256 agregado
dos 166 arquivos preexistentes em `AppData\Local\com.domus.remotedesk` permaneceu
idêntico imediatamente antes e depois da instalação.

O executável instalado abriu como WebView Tauri em `http://tauri.localhost`, mostrou
ausência de compartilhamento, manteve a captura local desabilitada e ocultou a janela
na bandeja ao receber o fechamento. A abertura gerou arquivos normais de cache do
WebView; nenhum dado foi removido. A automação não conseguiu operar o menu depois que
a janela ficou oculta, portanto o processo sem sessão foi encerrado pelo sistema e a
ação **Sair** da bandeja não foi comprovada nesse smoke. O artefato continua sem
Authenticode.

Em 14/11/2026, o candidato `0.1.1` foi instalado silenciosamente sobre essa base com
código de saída zero. O registro HKCU e o executável instalado passaram a informar
`0.1.1`. Os 197 arquivos então presentes em
`AppData\Local\com.domus.remotedesk` mantiveram o mesmo manifesto SHA-256 agregado
antes e depois do upgrade. Uma cópia recuperável da pasta do programa `0.1.0` foi
preservada no diretório temporário do usuário durante o ensaio.

O executável instalado `0.1.1` abriu com a nova interface, sem sessão, captura ou
controle ativo. O instalador usado teve SHA-256
`5B922EB84DF3B8DEF64E4E6126EE35636DA9A6898432F5E5407B3211AE8309E1` e permaneceu
sem Authenticode. A verificação do menu **Sair** da bandeja foi interrompida antes da
ação e continua pendente.

Isso comprova instalação limpa anterior e upgrade local nesta conta. API/relay reais,
identidades provisionadas, saída pela bandeja e uso em dois computadores continuam
não executados. Um upgrade local não comprova o comportamento em duas máquinas.

## Falha e recuperação

Se o upgrade falhar, não apague dados locais nem force downgrade. Preserve logs sem
segredos, encerre o processo com segurança e use uma nova versão corretiva assinada.
Desinstalação, troca de usuário ou remoção de dados DPAPI exigem plano e autorização
específicos, pois podem tornar as identidades locais irrecuperáveis.
