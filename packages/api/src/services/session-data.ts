export interface FrameProgress { frameId: string; next: number; parts: number; displayId: number; width: number; height: number; timestamp: number }
export interface DataValidationState { frame?: FrameProgress; nextSequence?: number }
type Role = 'operator' | 'agent'
type Scope = 'VIEW' | 'CONTROL'
const exact = (value: Record<string, unknown>, keys: string[]) => Object.keys(value).every(key => keys.includes(key))
const integer = (value: unknown, min: number, max: number): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max
const bounded = (value: unknown) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1

/** Validate one experimental data-plane message; no native capture or input is invoked here. */
export function validateSessionData(value: unknown, role: Role, scope: Scope, state: DataValidationState): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null
  const m = value as Record<string, unknown>
  if (!integer(m.seq, 0, Number.MAX_SAFE_INTEGER - 1) || m.seq !== (state.nextSequence ?? 0)) return null
  if (m.type === 'frame') {
    if (role !== 'agent' || !exact(m, ['type', 'seq', 'frameId', 'part', 'parts', 'displayId', 'width', 'height', 'format', 'timestamp', 'data']) ||
      typeof m.frameId !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(m.frameId) || !integer(m.parts, 1, 256) || !integer(m.part, 0, m.parts - 1) ||
      !integer(m.displayId, 0, 65535) || !integer(m.width, 1, 8192) || !integer(m.height, 1, 8192) || !integer(m.timestamp, 0, Number.MAX_SAFE_INTEGER) || m.format !== 'jpeg' ||
      typeof m.data !== 'string' || m.data.length < 4 || m.data.length > 8192 || !/^[A-Za-z0-9+/]*={0,2}$/.test(m.data)) return null
    const bytes = Buffer.from(m.data, 'base64')
    if (!bytes.length || bytes.length > 6144 || bytes.toString('base64') !== m.data) return null
    if (!state.frame) {
      if (m.part !== 0 || bytes.length < 2 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
      state.frame = { frameId: m.frameId, next: 0, parts: m.parts, displayId: m.displayId, width: m.width, height: m.height, timestamp: m.timestamp }
    }
    const f = state.frame
    if (m.frameId !== f.frameId || m.part !== f.next || m.parts !== f.parts || m.displayId !== f.displayId || m.width !== f.width || m.height !== f.height || m.timestamp !== f.timestamp) return null
    if (m.part === m.parts - 1) {
      if (bytes.length < 2 || bytes[bytes.length - 2] !== 0xff || bytes[bytes.length - 1] !== 0xd9) return null
      state.frame = undefined
    } else f.next++
    state.nextSequence = m.seq + 1
    return { ...m }
  }
  if (m.type !== 'input' || role !== 'operator' || scope !== 'CONTROL' || !exact(m, ['type', 'seq', 'device', 'kind', 'x_norm', 'y_norm', 'button', 'delta_x', 'delta_y', 'key', 'code', 'text', 'alt', 'ctrl', 'shift', 'meta'])) return null
  if (m.device === 'mouse') {
    if (!exact(m, ['type', 'seq', 'device', 'kind', 'x_norm', 'y_norm', 'button', 'delta_x', 'delta_y']) || !['move', 'down', 'up', 'click', 'double_click', 'scroll'].includes(String(m.kind)) || !bounded(m.x_norm) || !bounded(m.y_norm) ||
      (m.button !== undefined && !['left', 'right', 'middle'].includes(String(m.button))) ||
      (m.delta_x !== undefined && (typeof m.delta_x !== 'number' || !Number.isFinite(m.delta_x) || Math.abs(m.delta_x) > 100)) ||
      (m.delta_y !== undefined && (typeof m.delta_y !== 'number' || !Number.isFinite(m.delta_y) || Math.abs(m.delta_y) > 100))) return null
    state.nextSequence = m.seq + 1
    return { ...m }
  }
  if (m.device === 'keyboard') {
    if (!exact(m, ['type', 'seq', 'device', 'kind', 'key', 'code', 'text', 'alt', 'ctrl', 'shift', 'meta']) || !['down', 'up', 'type'].includes(String(m.kind)) ||
      !['key', 'code', 'text'].every(k => m[k] === undefined || (typeof m[k] === 'string' && (m[k] as string).length <= (k === 'text' ? 128 : 64))) ||
      !['alt', 'ctrl', 'shift', 'meta'].every(k => m[k] === undefined || typeof m[k] === 'boolean') ||
      (m.kind === 'type' ? typeof m.text !== 'string' || !m.text : typeof m.key !== 'string' || !m.key)) return null
    state.nextSequence = m.seq + 1
    return { ...m }
  }
  return null
}
