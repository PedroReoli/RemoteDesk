export type UiScreen =
  | 'app'
  | 'receive'
  | 'requests'
  | 'invitations'
  | 'provide'
  | 'connections'
  | 'history'
  | 'settings'
  | 'agents'
  | 'about'
  | 'advanced'

export type UiAction =
  | 'open_app'
  | 'navigate'
  | 'tutorial_start'
  | 'tutorial_step'
  | 'tutorial_skip'
  | 'tutorial_restart'
  | 'tutorial_finish'
  | 'code_generate'
  | 'code_paste'
  | 'request_send'
  | 'approve'
  | 'deny'
  | 'expire'
  | 'relay_start'
  | 'relay_stop'
  | 'cipher_confirm'
  | 'permission_revoke'
  | 'api_error'
  | 'ipc_error'
  | 'support_poll'
  | 'invite_open'
  | 'control_pause'
  | 'mcp_pairing'
  | 'operator_login'
  | 'relay_state'
  | 'toast_show'
  | 'toast_dismiss'

export type UiOutcome = 'started' | 'succeeded' | 'failed' | 'cancelled' | 'expired'
export type UiDiagnostic = (action: UiAction, outcome: UiOutcome, detail?: Record<string, string | number | boolean | null>) => void

export interface UiEvent {
  eventId: string
  correlationId: string
  timestamp: string
  screen: UiScreen
  action: UiAction
  outcome: UiOutcome
  durationMs: number
  version: string
  detail?: Record<string, string | number | boolean | null>
}

export interface UiEventInput {
  correlationId?: string
  screen: UiScreen
  action: UiAction
  outcome: UiOutcome
  startedAt?: number
  version?: string
  detail?: Record<string, string | number | boolean | null>
}
