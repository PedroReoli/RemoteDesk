import type { AgentPermissions, AgentProfileChoice } from '../hooks/useMcpPairing'

const key = 'domus.agent.preferences.v1'
const permissionKeys: (keyof AgentPermissions)[] = [
  'systemInfo', 'processesRead', 'processesManage', 'filesRead',
  'filesWrite', 'screenView', 'inputControl', 'executeCatalog',
]

export interface AgentPreferences {
  remember: boolean
  profile: AgentProfileChoice | null
  monitorId: number | null
  customMonitorIds: number[]
  durationMinutes: number | null
}

const defaults: AgentPreferences = { remember: true, profile: null, monitorId: null, customMonitorIds: [], durationMinutes: 30 }
const isMonitorId = (id: unknown): id is number =>
  typeof id === 'number' && Number.isInteger(id) && id >= 0 && id <= 0xffffffff

export function readAgentPreferences(): AgentPreferences {
  try {
    const data = JSON.parse(window.localStorage.getItem(key) ?? 'null') as Partial<AgentPreferences> | null
    if (!data || typeof data !== 'object') return defaults
    if (data.remember === false) return { ...defaults, remember: false }
    const choice = data.profile
    let profile = null
    if (choice && ['low', 'full', 'custom'].includes(choice.profile) &&
        permissionKeys.every(k => typeof choice.permissions?.[k] === 'boolean')) {
      const { systemInfo, processesRead, processesManage, filesRead, filesWrite,
        screenView, inputControl, executeCatalog } = choice.permissions
      profile = { profile: choice.profile, permissions: {
        systemInfo, processesRead, processesManage, filesRead, filesWrite, screenView, inputControl, executeCatalog,
      } }
    }
    const id = data.monitorId
    const duration = data.durationMinutes
    return {
      remember: true,
      profile,
      monitorId: isMonitorId(id) ? id : null,
      customMonitorIds: Array.isArray(data.customMonitorIds) ? [...new Set(data.customMonitorIds.filter(isMonitorId))] : [],
      durationMinutes: duration === null || [15, 30, 60, 240].some(value => value === duration)
        ? duration ?? null : defaults.durationMinutes,
    }
  } catch {
    return defaults
  }
}

export function writeAgentPreferences(preferences: AgentPreferences) {
  try {
    window.localStorage.setItem(key, JSON.stringify(preferences.remember ? preferences : { remember: false }))
  } catch { /* Keep the choices in memory. */ }
}
