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
}

export interface TutorialState {
  active: boolean
  index: number
  trigger: HTMLElement | null
}

export const TUTORIAL_STEPS: readonly TutorialStep[] = [
  { id: 'navigation', title: 'Escolha o caminho', instruction: 'Use Receber suporte ou Prestar suporte na navegação à esquerda.', target: '#primary-navigation' },
  { id: 'code', title: 'Código de uso único', instruction: 'Gere um código para receber ajuda ou cole o código recebido para atender.', target: '#tutorial-code' },
  { id: 'decision', title: 'Identidade e decisão', instruction: 'Abra Pedidos recebidos e selecione Revisar na janela nativa. Confira a identidade e a permissão antes de aprovar ou recusar.', target: '#host-consent-title' },
  { id: 'session', title: 'Canal cifrado', instruction: 'Depois de conectar, confira o estado do canal cifrado em Atendimento atual.', target: '#tutorial-session' },
  { id: 'sidebars', title: 'Contexto da sessão', instruction: 'Use Contexto no cabeçalho para abrir o painel com o modo atual e a confirmação do canal cifrado.', target: '#context-sidebar' },
  { id: 'stop-history', title: 'Encerrar e consultar', instruction: 'Durante a sessão, use Encerrar atendimento agora. Depois, abra Histórico na navegação.', target: '#session-stop' },
  { id: 'finish', title: 'Tutorial concluído', instruction: 'Você já conhece a jornada. Revise qualquer passo usando o botão de ajuda.', target: '#tutorial-trigger' },
] as const
