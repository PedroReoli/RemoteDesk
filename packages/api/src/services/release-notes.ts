const releases = [
  {
    version: '0.1.52',
    changes: [
      'A opção Mostrar a aura em gravações de tela permite gravar a borda e os indicadores do agente em capturas compatíveis.',
    ],
  },
  {
    version: '0.1.50',
    changes: [
      'A opção de iniciar com o Windows é consultada em segundo plano ao abrir a seção de inicialização.',
      'O diagnóstico de abertura separa o tempo de pintura do WebView da recepção da mensagem pelo Windows.',
    ],
  },
  {
    version: '0.1.49',
    changes: [
      'A abertura carrega a tela principal em paralelo com a proteção local e adia telas secundárias até a navegação.',
      'A barra de título arrasta a janela, e um duplo clique maximiza ou restaura.',
      'O título Conexão não recebe foco automático ao abrir. O foco por teclado permanece visível.',
    ],
  },
  {
    version: '0.1.48',
    changes: [
      'Opcionalmente, o mesmo cliente OAuth pode retomar a autorização depois de Sair com segurança, dentro da validade da sessão.',
      'O catálogo MCP ganhou ferramentas de leitura do histórico e do resumo de alterações do Git em pastas autorizadas.',
    ],
  },
  {
    version: '0.1.47',
    changes: [
      'Fechar e reabrir a janela mantém o MCP e a autorização vigente do mesmo cliente enquanto o RemoteDesk estiver na bandeja.',
      'O pareamento separa a opção de manter o MCP na bandeja da inicialização automática do servidor.',
      'A duração atual da sessão é respeitada pelo gateway HTTPS integrado.',
    ],
  },
  {
    version: '0.1.46',
    changes: [
      'Agentes ganhou opções de pareamento em um painel flutuante e destaque no perfil selecionado.',
      'Você pode escolher se quer guardar o perfil, a duração e os monitores neste PC.',
      'A bandeja mostra o estado do MCP e permite desligar o servidor. O MCP pode continuar ativo com a janela fechada.',
      'Os temas claros ficaram mais suaves e as telas ganharam transições curtas.',
    ],
  },
  {
    version: '0.1.45',
    changes: [
      'A tela Aura e atalhos usa toda a largura disponível e reorganiza indicadores e prévia conforme o espaço.',
      'Aparência ganhou os temas Coral, Carbono e Aço, com prévias e escolha salva.',
      'A janela principal ganhou uma barra de título que acompanha o tema, com botões de minimizar, maximizar e fechar.',
    ],
  },
  {
    version: '0.1.44',
    changes: [
      'Configurações ganhou prévias dos três temas, notas de versão e diagnóstico local.',
      'Aura e atalhos ficou mais compacta, com os ajustes finos agrupados.',
      'O tutorial ganhou navegação por setas, Home e End.',
      'O aplicativo ganhou a tela Sobre o RemoteDesk e ajustes para janelas menores.',
    ],
  },
  {
    version: '0.1.43',
    changes: [
      'Histórico, Agentes e Configurações voltaram à barra lateral.',
      'Permissões personalizadas passaram para um painel à direita.',
      'Configurações passou a exibir a seção selecionada.',
    ],
  },
  {
    version: '0.1.42',
    changes: [
      'Receber e Prestar suporte passaram a compartilhar a tela Conexão.',
      'O diagnóstico passou a incluir o resumo sanitizado das chamadas MCP.',
    ],
  },
]

function compareVersion(a: string, b: string) {
  const [aMajor, aMinor, aPatch] = a.split('.').map(Number)
  const [bMajor, bMinor, bPatch] = b.split('.').map(Number)
  return aMajor - bMajor || aMinor - bMinor || aPatch - bPatch
}

export function releaseNotesFor(version: string) {
  return releases.filter(release => compareVersion(release.version, version) <= 0).slice(0, 3)
}
