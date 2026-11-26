# Operação da API e do relay

Use este mapa com o `README.md` e `docs/PILOTO-WINDOWS.md`. Ele não substitui o
monitoramento do ambiente.

## Configuração validada no início

- `API_HOST` e `SIGNALING_LISTEN_HOST` aceitam somente IP explícito; o padrão é
  `127.0.0.1`.
- `PORT` e `SIGNALING_PORT` aceitam inteiros entre 1 e 65535.
- `LOG_LEVEL` aceita `trace`, `debug`, `info`, `warn`, `error`, `fatal` ou `silent`.
- `CORS_ORIGIN` aceita uma única origem HTTPS exata ou as origens HTTP locais
  aprovadas (`tauri.localhost`, `localhost` e loopback). Wildcard, credenciais,
  caminho, query e fragmento são rejeitados. A API não habilita credenciais de
  navegador. Só o `Origin` configurado recebe autorização CORS. O preflight
  permite `GET`, `HEAD`, `POST` e os headers `Authorization`, `Content-Type`,
  `Idempotency-Key`, `X-API-Key` e `X-Request-ID`. No instalador Windows,
  configure `http://tauri.localhost`. Para Vite, use `http://localhost:1420`
  em uma instância de desenvolvimento separada.
- Em produção, `JWT_SECRET` precisa ter pelo menos 32 caracteres.
- O papel de conta vem do cadastro ativo após a verificação do JWT. Os testes de
  rotas autenticam contas de fixture pelo mesmo fluxo de verificação. O cabeçalho
  `x-test-role` é ignorado em todos os ambientes.

Configuração inválida encerra o processo em vez de aplicar fallback permissivo.

Em produção, Helmet envia HSTS com `max-age=31536000` e uma CSP sem
`unsafe-inline`. A landing recebe nonces distintos para script e folha de
estilos, renovados a cada resposta. O HTML usa `Cache-Control: no-store`; o
JavaScript estático mantém cache independente. A documentação Swagger autoriza
por hash somente o CSS do logotipo injetado pela biblioteca. Revalide esse hash
no navegador se atualizar o Swagger UI. Preserve esses headers no proxy.

## Sinais operacionais

`/healthz` mede vida do processo e `/readyz` consulta o PostgreSQL. O relay registra
eventos de diagnóstico `connection_accepted`, `connection_rejected` e
`connection_closed` (nível `debug`), além dos eventos de sala `room_ready`,
`handshake_verified` e `room_closed`. Cada registro contém somente tipo, motivo
controlado e contagens atuais de sockets/salas; não inclui JWT, IP, pedido, usuário,
chave ou conteúdo transmitido.

Correlacione requisições HTTP pelo `x-request-id`. IDs fornecidos pelo cliente só
são preservados quando têm de 8 a 128 caracteres ASCII seguros; os demais recebem
UUID novo. Header, corpo de erro e log usam o mesmo valor. Respostas 5xx não devolvem
mensagens internas ao cliente. Use identificadores aleatórios, sem dados de usuário.
O log HTTP registra rota estática, método, status e duração. URL bruta, query,
parâmetros da rota, corpo, headers de autenticação e endereço do cliente ficam de
fora. Falhas de inicialização registram a etapa e, quando identificada, a variável
de configuração. Monitore externamente indisponibilidade de `/readyz`,
reinícios e repetição anormal de rejeições/fechamentos. Não invente limiares sem medir
o piloto.

Mantenha `DATABASE_URL`, `POSTGRES_PASSWORD`, `JWT_SECRET` e `MCP_API_KEYS`
(`API_KEYS` é o alias legado) fora de logs e relatórios. Os caminhos de TLS
`SIGNALING_TLS_CERT_PATH` e `SIGNALING_TLS_KEY_PATH` referenciam os arquivos
montados no runtime. Em diagnósticos, cite somente o nome da variável.

`SIGTERM` e `SIGINT` iniciam fechamento idempotente com prazo de dez segundos: novas
requisições param, o relay encerra as salas e aguarda suas auditorias, e só então o
Prisma desconecta. Falha ou timeout encerra o processo com código não zero. O Compose
concede 15 segundos antes de forçar a parada.

## Limites

Os contadores do relay são instantâneos e não persistentes. O rate limit HTTP é por
processo; múltiplas instâncias exigem limitação distribuída no proxy ou infraestrutura.
O Compose não fornece proxy HTTPS, firewall, armazenamento de logs, alertas nem
rotação de segredos.

## Testes de integração PostgreSQL

O gate de integração usa um PostgreSQL descartável local, com o banco
`remotedesk_validation` em `127.0.0.1` e schema `public`. A URL deve vir de
`REMOTEDESK_TEST_DATABASE_URL`. Configure `REMOTEDESK_REQUIRE_POSTGRES_TESTS=1`
para tornar a URL obrigatória, como na CI. Uma URL inválida falha mesmo no modo
opcional. Prepare migrations, seed e o administrador de validação conforme
`.github/workflows/database.yml` antes de executar a suíte.

## Imagens do container

O Dockerfile possui alvos distintos. `runtime` contém somente a API compilada,
dependências de produção e o cliente Prisma gerado; não contém pnpm, TypeScript,
testes ou fontes. `migrate` conserva a toolchain somente para a manutenção do
schema. Ambos executam como o usuário `node`, e o Compose seleciona o alvo correto
para cada serviço.

O Compose também remove todas as capabilities, ativa `no-new-privileges`, torna a
raiz somente leitura e fornece apenas `/tmp` efêmero de 64 MiB. O PostgreSQL mantém
seu volume persistente separado; API e migration não recebem volume gravável.

`pnpm check:api-deploy` recompila e importa o pacote isolado, rejeita dependências
de desenvolvimento ou fontes no runtime e confere os alvos do Docker/Compose. Esse
gate não substitui `docker compose config` nem a construção da imagem na CI.
