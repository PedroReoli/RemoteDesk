# E2E CLI — RemoteDesk

O comando `run` verifica a API, a conectividade com o banco e o catálogo da conta com requisições GET. A validação de sessões Windows está no [roteiro de piloto](PILOTO-WINDOWS.md).

## Uso

```sh
node scripts/e2e/cli.js run --json
node scripts/e2e/cli.js scenario health
node scripts/e2e/cli.js devices --json
node scripts/e2e/cli.js navigate frontend
node scripts/e2e/cli.js perf 10
```

Configure `REMOTEDESK_TOKEN` com o JWT de uma conta ativa. A API usa `http://localhost:3001` e o frontend de desenvolvimento usa `http://localhost:1420`. Substitua os endereços com `REMOTEDESK_API` e `REMOTEDESK_FRONTEND` quando necessário.

`run` consulta `/healthz`, `/readyz` e `/api/v1/devices/`. A saída do catálogo inclui o status HTTP e a contagem de dispositivos. O código de saída é 0 quando os três passos passam e 1 se algum falhar.

O CLI é deliberadamente somente leitura. Ele não oferece comandos de sessão, MCP,
captura ou entrada: essas rotas legadas permanecem bloqueadas na API. Para o piloto,
use o aplicativo nativo nas duas pontas.
