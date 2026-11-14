# Identidade do operador no Windows

Implementa o cadastro/rotação e a revogação definidos em
`packages/api/OPERATOR_IDENTITY.md`. Não habilita mídia, captura, entrada ou um
handshake. O cadastro local não equivale à autorização atual de uma sessão.

## Fluxo e contrato

Na aba **Identidade do operador**, informar origem HTTPS e e-mail/senha da conta.
A senha é apagada do campo antes do IPC e não fica em estado React ou storage.
O processo nativo autentica em `POST /api/v1/auth/login`, obtém o `sub` da conta da
resposta autenticada por TLS e usa o JWT apenas nessa operação. Não recebe um JWT
ou ID do renderer como autoridade para cadastrar a chave. A extração do `sub`
não é um verificador JWT independente: confia no endpoint de login da origem TLS
selecionada. Não há bypass de certificado, redirect ou proxy de ambiente.

1. Gerar chave Ed25519 com RNG do sistema e proteger a candidata antes do envio.
2. Enviar `POST /api/v1/operator-identity/` com JWT, senha, chave pública SPKI DER
   base64url, `expectedVersion` e assinatura base64url do JSON compacto UTF-8
   `["remotedesk-operator-key:v1",userId,expectedVersion,publicKey]`.
3. Exigir versão retornada exatamente `expectedVersion+1`; somente então publicar
   o estado `REGISTERED`. A versão inicial esperada é zero. Uma rotação confirmada
   gera outra chave e mantém a versão retornada para a próxima operação.
4. Para revogar, informar o ID da conta exibido no cadastro/consulta. O processo
   nativo fecha o relay local e grava `REVOKE_PENDING` **antes** do login/rede.
   Reautentica, exige que o ID corresponda à conta autenticada e chama
   `POST /api/v1/operator-identity/revoke` com senha. Somente `status: revoked`
   confirma a revogação e remove as seeds do journal atual.

Não há assinador genérico IPC, chave privada ou JWT de saída para o renderer.
O processo nativo retorna apenas origem, ID, última versão confirmada, fingerprint
público e estado. A senha passa temporariamente pelo campo e IPC para o Rust;
portanto isso não protege contra um renderer comprometido ou captura de teclado.
Buffers próprios sensíveis usam zeroização; bibliotecas HTTP/IPC podem manter
cópias temporárias que não têm garantia de apagamento físico imediato.

## Persistência, concorrência e falhas

`operator_store.rs` guarda o journal em
`app_local_data_dir/operator-identity/<hash-origem-conta>.dpapi`. DPAPI usa o usuário
Windows atual e contexto próprio com origem/conta; não usa LOCAL_MACHINE. Chaves
de agente e operador são separadas. A gravação usa arquivo temporário completo,
`sync_all` e publicação/substituição atômica, com lock de arquivo por conta mantido
durante a operação. Queda do processo libera o lock. Requer Rust com `File::try_lock`
(estabilizado em 1.89; validado aqui em 1.99.1).

Registro sem resposta, versão incompatível, 409 ou falha ao confirmar no disco
mantém `REGISTER_PENDING`. Repetição com a mesma versão reutiliza a candidata;
não gera outra silenciosamente. Esse estado nunca autoriza assinatura de sessão.
Revogação com falha de rede, login, conta divergente ou confirmação mantém
`REVOKE_PENDING`, inclusive após nova instância. Cadastro é recusado enquanto essa
pendência existir. Corrupção ou armazenamento indisponível falham sem substituir
o conteúdo existente. `REGISTERED` significa última confirmação, não consulta atual.

O backend atual não oferece GET da versão/chave/estado do operador. Assim, uma
resposta de registro perdida após commit pode causar 409 no retry, e um retry de
revogação já aplicada pode receber 403. O desktop **não** interpreta esses códigos
como sucesso nem adivinha a versão. A recuperação automática depende de consulta
autenticada do estado no backend; até lá, consultar o administrador e manter o
bloqueio. Após uma revogação confirmada, novo cadastro exige a versão atual do
servidor, que a resposta de revogação não informa.

Não apagar o journal para contornar pendências. DPAPI não impede comprometimento
do mesmo usuário Windows, administrador ou restauração de backup antigo. Falha
elétrica e durabilidade da substituição precisam de validação no equipamento real.
Revogar esta chave não comprova encerramento das sessões em outros computadores;
isso depende da revalidação no handshake/relay. Mídia continua bloqueada.

## Evidências e limites

`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --lib operator_identity -- --test-threads=1`

Sete testes nativos usam DPAPI/arquivos reais em diretórios temporários próprios:
cadastro e rotação com prova verificada, reload, chave cifrada, isolamento por
origem/conta, lock concorrente, corrupção preservada, resposta inválida, falha de
login, 500/409, candidata estável, conta divergente, revogação e gravação bloqueada.
HTTP e JWT são fixtures locais artificiais, sem senha, conta ou banco reais. Só os
helpers internos de teste recebem HTTP; comandos do aplicativo exigem HTTPS,
inclusive localhost/debug. Os arquivos temporários são removidos após os testes.

Testes frontend validam recusa no navegador, campo secreto limpo antes do IPC,
atualização da versão e exibição do bloqueio persistente após erro. Não comprovam
IPC instalado, login HTTPS real, migrations, rotação em PostgreSQL, duas contas
Windows, recuperação após reboot, handshake entre computadores ou mídia real.
