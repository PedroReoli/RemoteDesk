# squads de IA - RemoteDesk

Esta pasta contém a documentação produzida pelos squads de IA (Frontend e Backend)
para o projeto RemoteDesk. Cada squad tem sua própria subpasta.

## Squads

- `frontend-squad/` — análise, critérios de aceite, etapas e relatórios do squad de frontend.
- `backend-squad/` (a ser criada pelo squad de backend) — idem para backend.

## Regra de coordenação entre squads

Para que o frontend e o backend não alterem o mesmo arquivo ao mesmo tempo,
cada squad deve manter atualizado o arquivo:

`squads/<nome-do-squad>/STATUS-MEXENDO.md`

Formato obrigatório (um bloco por arquivo tocado):

```
ARQUIVO: <caminho relativo>
SQUAD: frontend | backend
STATUS: mexendo | aguardando | observando | finalizado
INICIO: <data/hora>
FIM: <data/hora ou -> 
NOTA: <descrição curta do que está sendo feito>
```

Antes de editar um arquivo, verifique se outro squad marcou `mexendo` nele.
Se estiver em `mexendo`, aguarde ou coordene. Ao terminar, mude para `finalizado`
e registre o commit/hash.
