# Caminho de teste da aplicação até o piloto

O fluxo padrão foi substituído pela jornada por código. Para o candidato atual,
comece por `SUPORTE-SIMPLIFICADO.md`. O roteiro abaixo registra a interface anterior,
que permanece nas ferramentas avançadas; não exige preencher chaves e IDs para a
jornada nova. Os critérios de aceite físico e de segurança continuam válidos.

Preparado em 17/11/2026. Este é um roteiro, não uma declaração de aprovação.
Registre cada cenário como APROVADO, REPROVADO ou NÃO EXECUTADO. Não transforme
teste automatizado com mocks em evidência de sessão remota real.

## Etapa 1 — conferir as interfaces neste PC

1. Execute `npm run ops`, escolha [8] DESIGN SYSTEM (SITE).
2. Confirme `http://127.0.0.1:1421`: galeria, botões, campos, checkbox e seleção.
   Nenhuma janela Tauri deve ser iniciada por essa opção.
3. Em outro terminal, execute `npm run ops`, escolha [1] APP DESKTOP (TAURI).
   O Vite inicia em 1420 e o Tauri compila/abre. Não inicie o Vite separadamente.
4. Confirme ausência de Design System em todas as áreas do aplicativo.
5. Confira Por onde começar, os dois atalhos e a URL publicada preenchida.
6. Navegue pelas sete áreas com teclado e mouse. O foco deve chegar ao título da
   área; campos, botões e seções avançadas precisam ter foco visível.
7. Abra/recolha Diagnóstico avançado no relay. Não envie sinais aleatórios.

Resultado esperado: galeria e produto independentes, navegação compreensível,
sem autenticação, captura ou entrada automática. Essa etapa pode usar frontend
no navegador para avaliar layout; funções nativas devem permanecer bloqueadas nele.

## Etapa 2 — escolher ambiente antes de autenticar

O app em desenvolvimento carrega a origem `http://localhost:1420`. A VPS atual
aceita `http://tauri.localhost`, usada pelo app instalado. Há incompatibilidade
confirmada por preflight HTTP; 204 no OPTIONS não significa CORS aceito.

- Para testar o piloto contra a VPS: use o instalador Windows do candidato,
  conferindo hash e assinatura. O instalador antigo não recebe mudanças do checkout.
- Para desenvolver com Vite: prepare API e PostgreSQL descartáveis com a origem
  exata `http://localhost:1420`, seguindo README e documentação de operação.
  Use `VITE_API_URL` explícita para esse destino antes de iniciar o Vite.

Não use `*`, não desative validação TLS nem execute migrations no banco existente
para resolver uma falha de login. A galeria não precisa de API ou banco.

Para gerar o candidato local, no diretório `apps/desktop`:

```powershell
node ./node_modules/@tauri-apps/cli/tauri.js build --bundles nsis -- --locked
```

O resultado fica em `apps/desktop/src-tauri/target/release/bundle/nsis`.
Confira SHA-256 e Authenticode. Não instale durante uma sessão de suporte ativa.
Um instalador de teste sem assinatura não é release de produção.

## Etapa 3 — preparar dados e testar acesso

Pré-requisitos: administrador conhecido, conta OPERATOR de teste e dispositivo
com concessão explícita. A existência de API e banco não comprova essas contas.
Siga `packages/api/AUTH_BOOTSTRAP.md`. Não rode bootstrap sobre banco com usuários
nem altere usuários existentes para contornar o procedimento.

O administrador deve preparar o cadastro do host, concessão VIEW e convite de uso
único conforme `PILOTO-WINDOWS.md`. Não coloque credenciais em issues, relatório ou Git.

Ensaios no ambiente escolhido:

1. Login com senha incorreta: negar, sem revelar detalhes da conta.
2. Login com conta válida: catálogo apenas dos dispositivos concedidos.
3. Conta sem concessão: vazio explicativo ou negação; nunca catálogo alheio.
4. Recarregar catálogo: indicador de operação, sucesso ou erro visível.
5. Expiração: remover acesso e encerrar canal; nova autenticação necessária.
6. Sair: limpar credencial em memória e confirmar encerramento local.
7. API fora do ar: mostrar erro e permitir nova tentativa, sem estado falso de sucesso.

Use ambiente descartável para falhas induzidas; não derrube a VPS compartilhada.
Não conclua que o remoto funciona ao terminar esta etapa.

## Etapa 4 — preparar as duas pontas

1. Escolha o segundo Windows e execute nele o BAT de `tools/piloto`.
2. Envie o TXT por canal privado para permitir o IPv4 no firewall do relay.
   Falha do relay antes da liberação é esperada. Mudança de IP exige nova conferência.
3. Use o mesmo instalador/hash nos dois computadores e pessoas nas duas pontas.
4. No host, prepare identidade, compare fingerprint e aceite o convite no diálogo
   Windows. Convite inválido, reutilizado ou expirado deve ser rejeitado.
5. No operador, registre a identidade com a conta de teste; compare chaves por
   canal autenticado independente. Não adivinhe versões em estado pendente.
6. Execute preflight no ambiente correspondente e ensaio de backup/restauração em
   banco novo autorizado. Falha bloqueia o piloto; não restaure sobre o banco atual.

Prepare convite/chaves antes de solicitar a sessão: o pedido tem prazo curto.
Guarde apenas IDs de correlação necessários em registro privado, nunca tokens.

## Etapa 5 — VIEW primeiro

1. Operador: Dispositivos → selecionar host → Somente visualização → Solicitar
   consentimento. Confira o mesmo pedido nas duas pontas.
2. Host: Consentimento no host → Consultar pedidos → Revisar na janela nativa.
3. Primeiro recuse: não pode chegar imagem ou entrada ao operador.
4. Faça novo pedido e aprove; operador atualiza a decisão e continua para Relay TLS.
5. As duas pontas selecionam o papel correto e conferem a chave pública da outra
   ponta. Conecte o relay dentro da validade do pedido.
6. Host lista monitores, escolhe um e autoriza no segundo diálogo Windows.
7. Operador abre a tela autorizada; host muda algo fisicamente numa janela de teste.
8. Confirme a mudança real na outra máquina. Entrada deve permanecer indisponível.
9. Pare localmente no host. A imagem deve cessar; reconexão exige novo pedido.

Aceite: mudança física vista entre computadores distintos, somente monitor autorizado,
ausência de controle em VIEW e parada verificável. Dois processos locais não bastam.

## Etapa 6 — CONTROL e falhas

Somente após VIEW aprovado: administrador concede CONTROL explicitamente e um novo
pedido é aprovado pelo host. Trabalhe apenas em janela descartável de teste.

- Mouse, clique, digitação e rolagem: efeitos observados na máquina atendida.
- Tab e perda de foco: navegação local e liberação de entrada conforme o contrato.
- Parada local, revogação na API, retirada de concessão e expiração: registrar
  momento do comando e última imagem/entrada; nenhuma entrada posterior à parada.
- Perda de rede de teste: bloquear sessão; retorno da rede não restaura consentimento.
- Fechamento/reabertura do app: sem compartilhamento automático.
- Monitor errado, chave divergente e pedido inválido: negar sem iniciar captura.

Confronte o resultado com `PILOTO-WINDOWS.md` e `apps/desktop/NATIVE_IO_DESKTOP.md`.
Não execute testes físicos `ignored` neste PC em uso. Eles exigem host autorizado
e ocioso e autorização específica.

## Etapa 7 — decidir prontidão para produção

Só avançar depois de resolver os bloqueios e anexar evidência ao candidato exato:

- CI do commit escolhido e integrações PostgreSQL em banco isolado.
- Todos os cenários remotos anteriores aprovados com instalador nas duas pontas.
- Instalação limpa e upgrade, integridade e Authenticode válidos para release.
- Restauração ensaiada, rollback revisado, renovação TLS e allowlist operacionais.
- Revisão de segurança final e decisões de dados/retenção aprovadas pelos responsáveis.
- Desempenho medido: primeira imagem, FPS, latência, revogação, CPU e memória.
  Não há SLO de produção aprovado nesta revisão; definir metas antes do aceite.
- Pessoa sem acompanhamento técnico consegue concluir as duas jornadas e parar a
  sessão. Registrar onde precisou de ajuda e quantas intervenções ocorreram.

## Registro de cada sessão

Copie este bloco para um registro privado da rodada:

```text
Data e ambiente:
Commit / instalador / SHA-256 / assinatura:
Windows e rede de cada ponta (sem IP público em relatório compartilhado):
Pessoas responsáveis / autorização:
Cenário e passos:
Esperado:
Observado:
Resultado: APROVADO | REPROVADO | NÃO EXECUTADO
Tempos, consumo e evidência sem tela ou credenciais:
Bloqueio e próxima ação:
```

Estado inicial desta rodada: UI local revisada e suítes locais executadas;
login real, provisionamento, instalação do novo candidato e sessão entre dois
computadores NÃO EXECUTADOS.
