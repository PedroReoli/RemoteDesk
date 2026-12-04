export type TutorialStepId =
  | 'navigation'
  | 'code'
  | 'decision'
  | 'session'
  | 'sidebars'
  | 'stop-history'
  | 'finish'

export interface TutorialStep {
  id: TutorialStepId
  title: string
  instruction: string
  target: string
  page?: 'receive' | 'requests' | 'history'
}

export interface TutorialState {
  active: boolean
  index: number
  trigger: HTMLElement | null
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { id: 'navigation', title: 'Escolha o caminho', instruction: 'Em Receber suporte, você cria um convite. Em Prestar suporte, usa o convite que recebeu.', target: '.domus-connection-switch, #connection-home' },
  { id: 'code', title: 'Código de uso único', instruction: 'Gere um convite e compartilhe o link com o prestador que você conhece.', target: '#tutorial-code, #connection-home', page: 'receive' },
  { id: 'decision', title: 'Identidade e decisão', instruction: 'Abra Pedidos recebidos e selecione Revisar pedido. Confira a identidade e a permissão na janela do Windows antes de decidir.', target: '#tutorial-review-request, #connection-requests, #connection-home', page: 'requests' },
  { id: 'session', title: 'Canal cifrado', instruction: 'Depois de conectar, confira o estado do canal cifrado em Atendimento atual.', target: '#tutorial-session, #context-toggle' },
  { id: 'sidebars', title: 'Contexto da sessão', instruction: 'Use Contexto no cabeçalho para abrir o painel com o modo atual e a confirmação do canal cifrado.', target: '#context-toggle' },
  { id: 'stop-history', title: 'Encerrar e consultar', instruction: 'Durante o atendimento, use Encerrar sessão na barra. Depois, consulte o Histórico.', target: '#session-stop, #nav-history' },
  { id: 'finish', title: 'Tutorial concluído', instruction: 'Você já conhece a jornada. Revise qualquer passo usando o botão de ajuda.', target: '#tutorial-trigger' },
] as const
