# Ambiente isolado do piloto

Este Compose executa PostgreSQL 16, a API Fastify e o relay TCP/TLS da própria
API. Ele não usa `hbbs` ou `hbbr`. A API HTTP fica publicada somente no loopback
do servidor para ser colocada atrás de um proxy HTTPS; a porta do relay já fala
TLS e precisa ser liberada somente para as redes autorizadas do piloto.

## Pré-requisitos

Defina fora do Git:

- `POSTGRES_PASSWORD`: senha própria do banco;
- `JWT_SECRET`: segredo aleatório forte;
- `CORS_ORIGIN`: origem exata do WebView, `http://tauri.localhost` no instalador
  Windows atual (não é a URL HTTPS da API);
- `SIGNALING_BIND_ADDRESS`: IPv4 exato da interface protegida ou VPN que receberá
  o relay; `0.0.0.0` não é aceito pelo preflight;
- `SIGNALING_TLS_CERT_FILE`: caminho absoluto no host para o certificado PEM;
- `SIGNALING_TLS_KEY_FILE`: caminho absoluto no host para a chave PEM correspondente;
- opcionalmente `POSTGRES_USER`, `POSTGRES_DB`, `API_PORT`, `SIGNALING_PORT` e `LOG_LEVEL`.

O certificado precisa ser confiável no Windows e conter o hostname da URL HTTPS da
API/relay usado pelos clientes. Essa URL é diferente da origem CORS local do WebView.
Não coloque certificados privados, `.env` ou dumps no repositório. Restrinja também
a interface do relay por firewall às redes autorizadas; o bind específico reduz
exposição acidental, mas não substitui controle de rede e proteção contra DoS.

## Revisão antes de iniciar

Valide a renderização sem iniciar serviços:

```sh
docker compose --env-file /caminho/seguro/remotedesk.env \
  -f infra/docker/docker-compose.vps.yml config
```

As migrations não rodam automaticamente. Depois de revisar um backup e confirmar
que o destino é o banco isolado correto, aplique-as explicitamente:

```sh
docker compose --env-file /caminho/seguro/remotedesk.env \
  -f infra/docker/docker-compose.vps.yml --profile maintenance run --rm migrate
```

Em seguida, inicie `postgres` e `api`, confira `/readyz` através do proxy HTTPS e
execute o provisionamento descrito em `packages/api/AUTH_BOOTSTRAP.md`. O aceite
entre computadores continua seguindo `docs/PILOTO-WINDOWS.md`.

API e migration executam sem capabilities Linux, com `no-new-privileges` e raiz
somente leitura. Apenas `/tmp` é efêmero e limitado a 64 MiB; certificados continuam
montados somente para leitura. Não adicione diretórios graváveis sem documentar a
necessidade, o conteúdo, a retenção e o limite. `HOME` aponta para `/tmp` para que
ferramentas não tentem gravar no perfil imutável do usuário `node`.

O contexto de build usa allowlist no `.dockerignore`: somente manifests raiz e os
pacotes `api`, `database` e `shared` são enviados ao daemon. Ambientes, certificados,
chaves, bancos locais, backups, logs e artefatos gerados permanecem excluídos.

Antes do aceite, gere o dump e faça a restauração em um banco novo com prefixo
`remotedesk_restore_` usando os scripts descritos no README raiz. O verificador
recusa banco existente e não remove automaticamente uma tentativa falha. Fazer
backup sem demonstrar restauração não constitui um procedimento de recuperação.

Esta configuração ainda precisa de build e execução em um host com Docker. Ela
não define proxy HTTPS, firewall, rotação de segredos, monitoramento, atualização
ou backup off-site; esses itens precisam de procedimentos do ambiente escolhido.
Os sinais já emitidos pela aplicação estão resumidos em
`packages/api/OPERATIONS.md`.
