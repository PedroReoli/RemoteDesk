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
* **IP da VPS:** `desk.reolicodeapi.com`
* **Diretório na VPS:** `/opt/services/remotedesk/`
* **Ambiente Seguro (.env):** Armazenado no servidor e espelhado localmente no cofre `E:\AI_HUB\cofre\remotedesk.env` (nunca versionado no Git).

---

## 🕹️ Menu de Operações Automatizadas (`Domus Ops`)

Todas as rotinas operacionais estão integradas diretamente no CLI do projeto:

```bash
# Executa o menu interativo e selecione [7]
pnpm ops

# Ou execute diretamente o submenu da VPS:
pnpm ops:vps
```

### Funcionalidades do Menu:
1. **Verificar status dos containers e /readyz:** Exibe o estado do Docker na VPS e testa o healthcheck via HTTPS.
2. **Deploy completo da API na VPS:** Compacta o código (sem `node_modules`), envia via SCP, reconstrói a imagem Docker e reinicia os containers com zero downtime.
3. **Executar Migrations do Prisma:** Roda o container de migração de forma isolada aplicando novos schemas no PostgreSQL da VPS.
4. **Fazer backup do banco PostgreSQL da VPS:** Gera um dump binário (`pg_dump -F c`) no banco remoto e faz download automático para a pasta `data/backups/`.
5. **Sincronizar .env seguro:** Envia o arquivo do cofre local (`E:\AI_HUB\cofre\remotedesk.env`) para `/opt/services/remotedesk/.env` na VPS com permissões `600`.
6. **Ver logs da API em tempo real:** Conecta via SSH interativo exibindo `docker compose logs -f`.
7. **Reiniciar serviço da API:** Reinicia apenas o container da API.

---

## 🔒 Segurança e Boas Práticas
* **Isolamento:** A API executa com usuário `node` sem privilégios (`cap_drop: ALL`, `no-new-privileges: true`).
* **Root Read-Only:** O container da API tem sistema de arquivos raiz somente leitura, com `/tmp` em tmpfs limitado a 64 MB.
* **Acesso SSH:** Autenticação exclusiva por chave ED25519 (`~/.ssh/id_ed25519_hostinger`).
