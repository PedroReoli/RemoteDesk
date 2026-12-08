# 🚀 Deploy e Operações da API na VPS Hostinger

Este documento descreve como a API corporativa do **Domus RemoteDesk** é implantada, gerenciada e mantida na VPS Hostinger sob o domínio **`desk.reolicodeapi.com`**.

---

## 🏗️ Arquitetura de Produção

```mermaid
flowchart LR
    Client["Clientes / Desktop App"] -->|"HTTPS (Porta 443)"| Traefik["Traefik Edge Proxy"]
    Traefik -->|"HTTP (Porta 3001)"| API["Container: remotedesk-api"]
    API -->|"Conexão Interna (Porta 5432)"| DB[("PostgreSQL 16: remotedesk-postgres")]
```

* **Domínio Público:** `https://desk.reolicodeapi.com`
* **Certificado SSL:** Let's Encrypt (gerenciado e renovado automaticamente pelo Traefik)
* **Diretório na VPS:** `/opt/services/remotedesk/`
* **Ambiente Seguro (.env):** Armazenado no servidor e no cofre local. Informe ao CLI o caminho local com `REMOTEDESK_VPS_ENV_FILE`.

---

## 🕹️ Menu de Operações Automatizadas (`Domus Ops`)

Todas as rotinas operacionais estão integradas diretamente no CLI do projeto:

```bash
# Executa o menu interativo e selecione [7]
pnpm ops

# Ou execute diretamente o submenu da VPS:
pnpm ops:vps
# Equivalente com npm:
npm run ops:vps
```

Configure `REMOTEDESK_VPS_SSH_TARGET` com o destino SSH da VPS ou use o alias
`remotedesk-vps` na configuração do OpenSSH. Como alternativa, defina
`sshTarget` e `envFile` em `.privado/vps-ops.json`, que é ignorado pelo Git.

### Funcionalidades do Menu:
1. **Verificar status dos containers e /readyz:** Exibe o estado do Docker na VPS e testa o healthcheck via HTTPS.
2. **Deploy da API na VPS:** Envia por SCP a API e as dependências do monorepo, usa o Compose instalado na VPS e reconstrói e recria somente o contêiner da API. A prontidão é verificada em `/readyz`. Sessões em andamento podem ser interrompidas durante a troca do contêiner.
3. **Executar Migrations do Prisma:** Roda o container de migração de forma isolada aplicando novos schemas no PostgreSQL da VPS.
4. **Fazer backup do banco PostgreSQL da VPS:** Gera um dump binário (`pg_dump -F c`) no banco remoto e faz download automático para a pasta `data/backups/`.
5. **Sincronizar .env seguro:** Envia o arquivo de ambiente configurado para `/opt/services/remotedesk/.env` na VPS com permissões `600`.
6. **Ver logs da API em tempo real:** Conecta via SSH interativo exibindo `docker compose logs -f`.
7. **Reiniciar serviço da API:** Reinicia apenas o container da API.
8. **Publicar instalador Windows:** Envia o NSIS x64 da versão atual, verifica SHA-256 na VPS e conclui a publicação com uma troca atômica no diretório de downloads.
9. **Rollback da API:** Usa uma imagem explícita e confirma a prontidão.

Após publicar, compare a versão do release com `/healthz` e `/openapi.json`.
O Swagger UI em `/docs/` mostra o release publicado e as rotas de suporte
continuam em `/api/v1`. Confira a versão do instalador e o SHA-256 em
`/download/info` e compare com o arquivo servido em `/download`.

## Atualizar pelo aplicativo Windows

O botão **Atualizar agora** fica disponível quando o aplicativo instalado
contém a chave pública de release do RemoteDesk e `/download/info` anuncia
um instalador mais recente com assinatura Tauri. O Windows pede confirmação
antes do download. O aplicativo valida o tamanho, o SHA-256 e a assinatura
vinculada à versão antes de iniciar o instalador. Encerre qualquer sessão de
suporte ou aguarde a limpeza nativa antes de atualizar.

Para preparar um release com atualização integrada:

1. Gere o NSIS x64 com a mesma chave pública incorporada em
   `apps/desktop/src-tauri/keys/update.pub`. Mantenha a chave privada
   protegida no cofre local e informe o diretório em `REMOTEDESK_UPDATER_KEY_DIRECTORY` ou com `-KeyDirectory`.
2. Na conta Windows responsável pela assinatura, execute
   `pwsh -File scripts/windows/sign-updater.ps1 -InstallerPath "<instalador>"`.
   O script usa a senha protegida por DPAPI na conta Windows que configurou
   o cofre e vincula a assinatura à versão do instalador. Se usar
   Authenticode, assine primeiro com Authenticode e depois gere o `.sig`.
3. Publique o `.exe` e o arquivo `.exe.sig` no caminho de publicação. A
   opção 8 do menu envia ambos quando encontra a assinatura ao lado do
   instalador. Com a chave oficial configurada, a opção 8 exige o arquivo
   de assinatura. Confirme a presença de `updateSignature` em `/download/info`.

A instalação inicial com a chave pública incorporada é manual. O botão
**Atualizar agora** aparece quando houver uma versão mais recente assinada.
Preserve a chave de release e planeje uma cópia de recuperação antes de
trocar a máquina de assinatura. A proteção DPAPI depende da conta e do ambiente Windows.

---

## 🔒 Segurança e Boas Práticas
* **Isolamento:** A API executa com usuário `node` sem privilégios (`cap_drop: ALL`, `no-new-privileges: true`).
* **Root Read-Only:** O container da API tem sistema de arquivos raiz somente leitura, com `/tmp` em tmpfs limitado a 64 MB.
* **Acesso SSH:** Autenticação exclusiva por chave ED25519 (`~/.ssh/id_ed25519_hostinger`).

## Relay do piloto — verificação em 17/11/2026

O relay foi habilitado no container existente, com bind no IPv4 específico da VPS
e porta TCP 3002. A API HTTPS continua em 443. A allowlist na chain
`REMOTEDESK-RELAY`, chamada por `DOCKER-USER`, permite inicialmente somente o IPv4
da conexão de administração usada na configuração; demais origens são descartadas.
O serviço `remotedesk-relay-firewall.service` reaplica as regras após o Docker iniciar.
Para acrescentar uma rede autorizada, atualize o script root-only
`/usr/local/sbin/remotedesk-relay-firewall` e reaplique o serviço. Não libere a porta
globalmente. O diagnóstico em `tools/piloto` coleta os dados para essa liberação.

O certificado de `desk.reolicodeapi.com` é extraído do armazenamento ACME do
Traefik por `scripts/ops/sync-relay-tls.py`, instalado como
`/usr/local/sbin/remotedesk-sync-relay-tls`. Certificado e chave ficam fora do Git,
em `/opt/services/remotedesk/tls`, com diretório 0750 e arquivos 0640, root:1000,
montados somente para leitura no container. O processo valida hostname, validade
e correspondência da chave antes da substituição. O cron
`/etc/cron.d/remotedesk-relay-tls` verifica a renovação a cada hora e reinicia apenas
a API quando o material carregado muda. Isso interrompe sessões ativas; a renovação
deve ser observada durante o piloto. Falhas ficam no log operacional dedicado.

O `.env` remoto conserva `SIGNALING_RELAY_ENABLED=true`, `SIGNALING_TLS_DIRECTORY`,
`SIGNALING_BIND_ADDRESS` e `SIGNALING_PORT`. Não copie seu conteúdo para relatórios.
Antes da alteração, Compose e ambiente foram copiados para um diretório root-only
`config-backup-*` no diretório do serviço. Rollback exige restaurar esses dois
arquivos da cópia escolhida e recriar somente `api` com `up -d --no-deps api`;
o banco não precisa ser reiniciado ou migrado.

Verificado deste Windows: API `/readyz`, handshake TLS 1.3 com certificado confiável
na porta 3002 e container saudável. Não houve migration nem alteração de dados.
Sessão instalada VIEW/CONTROL entre dois computadores continua não executada.
