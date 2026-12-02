import type { UiEvent, UiEventInput } from '../types/uiEvents'

export const UI_LOG_VERSION = 'visual-02'
const MAX_EVENTS = 300

const SENSITIVE_KEYS = new Set([
  'password', 'token', 'accesstoken', 'code', 'cookie', 'authorization', 'secret', 'jwt', 'email',
])
const SENSITIVE_PATTERN = /(password|token|accessToken|code|cookie|authorization|secret|jwt|RD1\.|:\/\/|[\w.+-]+@[\w-]+\.[\w.]+)/i
const REDACTED = '[REDACTED]'

export function redact(value: string): string {
  return SENSITIVE_PATTERN.test(value) ? REDACTED : value
}

export function redactDetail(detail: UiEventInput['detail']): UiEventInput['detail'] {
  if (!detail) return detail
  const output: Record<string, string | number | boolean | null> = {}
  for (const [key, value] of Object.entries(detail)) {
    if (SENSITIVE_KEYS.has(key.toLowerCase())) output[key] = REDACTED
    else output[key] = typeof value === 'string' ? redact(value) : value
  }
  return output
}

export function createCorrelationId(random: () => string = defaultRandom): string {
  return `corr_${random()}`
}

function defaultRandom(): string {
  const cryptoRef = globalThis.crypto as Crypto | undefined
  if (cryptoRef?.randomUUID) return cryptoRef.randomUUID()
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2)}`
}

export class UiEventLog {
  private readonly events: UiEvent[] = []
  private sequence = 0

  constructor(
    private readonly version: string = UI_LOG_VERSION,
    private readonly now: () => number = () => Date.now(),
    private readonly random: () => string = defaultRandom,
  ) {}

  append(input: UiEventInput): UiEvent {
    const event: UiEvent = {
      eventId: `evt_${++this.sequence}_${this.random()}`,
      correlationId: input.correlationId || createCorrelationId(this.random),
      timestamp: new Date(this.now()).toISOString(),
      screen: input.screen,
      action: input.action,
      outcome: input.outcome,
      durationMs: Math.max(0, this.now() - (input.startedAt ?? this.now())),
      version: input.version || this.version,
      ...(input.detail ? { detail: redactDetail(input.detail) } : {}),
    }
    this.events.push(event)
    if (this.events.length > MAX_EVENTS) this.events.shift()
    return event
  }

  list(): readonly UiEvent[] { return this.events }

  find(eventId: string): UiEvent | undefined { return this.events.find(event => event.eventId === eventId) }
}
