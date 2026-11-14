# Plano experimental de mídia e entrada

O relay contém um plano de dados de teste, mas a aplicação normal **não o habilita**: não há configuração de ambiente para liberar esse caminho. A opção interna `experimentalDataPlaneForTests` só funciona com `NODE_ENV=test` e é usada por testes locais. Captura e injeção nativas continuam bloqueadas. Aprovação registrada na API é uma declaração do agente, não prova independente de consentimento humano.

Os testes TLS usam o protocolo de conexão de `SIGNALING_RELAY.md`. Após `ready`, o agente pode enviar fragmentos de um JPEG ao operador:

```json
{"type":"frame","seq":0,"frameId":"f1","part":0,"parts":1,"displayId":0,"width":1,"height":1,"format":"jpeg","timestamp":123,"data":"BASE64_DO_FRAGMENTO"}
```

Cada fragmento contém bytes codificados em Base64 padrão separadamente. `part` começa em zero, `parts` vai de 1 a 256, e os fragmentos devem ser consecutivos, com metadados idênticos. O primeiro precisa começar com `FF D8` e o último terminar com `FF D9`; o relay não decodifica nem comprova a integridade visual do JPEG. `frameId` aceita até 64 caracteres alfanuméricos, `_` ou `-`; dimensões são limitadas a 8192, `displayId` a 65535 e `timestamp` deve ser inteiro seguro em milissegundos. Cada fragmento comporta até 6144 bytes. O receptor deve impor limite próprio, descartar o frame incompleto na desconexão e decodificar apenas após receber todos os fragmentos.

Com escopo `CONTROL`, o operador pode enviar entrada ao agente:

```json
{"type":"input","seq":0,"device":"mouse","kind":"move","x_norm":0.5,"y_norm":0.5}
```

Mouse aceita `move`, `down`, `up`, `click`, `double_click`, `scroll`, coordenadas normalizadas entre 0 e 1, `button` opcional (`left`, `right`, `middle`) e `delta_x`/`delta_y` opcionais entre -100 e 100. Teclado aceita `device: "keyboard"`, `kind: "down" | "up" | "type"`, `key`/`code` até 64 caracteres, `text` até 128 e modificadores booleanos `alt`, `ctrl`, `shift`, `meta`. Campos adicionais, direção errada ou entrada em `VIEW` encerram as pontas. Esse contrato não executa comandos no host.

Cada mensagem é revalidada contra pedido aprovado, expiração, operador, agente e concessão; o monitor fecha as pontas em falha ou revogação. `seq` começa em zero e cresce exatamente um por mensagem de dados em cada direção; repetição e lacuna encerram o canal. A sequência reinicia em cada conexão e não protege contra replay entre conexões. A checagem periódica não é instantânea e pode haver corrida após a verificação. O limite atual de 20 mensagens por segundo e 6144 bytes por fragmento, mais uma transação por mensagem, é experimental e não foi validado para vídeo fluido. Neste plano estruturado exclusivo de testes, o relay pode ler os dados. A ponte dedicada do desktop usa envelopes cifrados separados, descritos abaixo.

`src/services/experimental-e2e.ts` define a derivação X25519/HKDF e AES-GCM com contadores por direção usada como referência interoperável pelo desktop Rust. O relay encaminha os envelopes sem obter as chaves de sessão. As chaves efêmeras são vinculadas ao pedido e às identidades Ed25519 pelo handshake mútuo, e as pontas exigem conferência independente do fingerprint. O protocolo continua experimental: não recebeu revisão criptográfica externa nem validação física entre computadores, portanto não deve ser apresentado como E2E pronto para produção.

Na ponte dedicada atual, o desktop monta e desmonta fragmentos com limites,
associa os pacotes ao pedido, valida certificados e mantém captura/entrada sujeitas
ao consentimento nativo e à revalidação contínua. Ainda faltam validação física das
corridas de revogação e falhas de rede, política de troca de chaves, controle de
congestionamento e proteção contra replay entre conexões. O relay agora audita
abertura, handshake e encerramento do transporte, mas não o início/fim efetivo de
mídia ou entrada. Os testes atuais usam dois clientes TLS no mesmo computador,
banco simulado e JPEG gerado para teste; não demonstram imagem da tela, comandos
no destino, desempenho ou uso em produção. Os testes PostgreSQL e entre dois
computadores permanecem requisitos separados.
