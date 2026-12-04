import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import SupportApp from '../SupportApp'
import { configureApi } from '../services/apiClient'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))
vi.mock('@tauri-apps/api/event', () => ({ listen: vi.fn(async () => vi.fn()) }))

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
    ok: true,
    json: async () => ({ version: '0.1.1', available: false }),
  }))
})

afterEach(() => {
  vi.useRealTimers(); vi.unstubAllGlobals(); vi.resetAllMocks(); localStorage.clear()
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__
  configureApi('https://desk.reolicodeapi.com', '', 'bearer')
})
function native() {
  ;(window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {}
  vi.mocked(listen).mockResolvedValue(vi.fn())
}
async function render() {
  const container = document.createElement('div'); document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(<SupportApp />))
  const click = async (label: string) => {
    const buttons = [...container.querySelectorAll('button'), ...document.querySelectorAll<HTMLButtonElement>('.domus-agent-drawer button, .domus-mcp-options button')]
    const button = buttons.find(b => !b.closest('[hidden]') && (b.getAttribute('aria-label') ?? b.textContent?.trim()) === label)
    expect(button).toBeDefined()
    await act(async () => button!.click())
    for (let attempt = 0; attempt < 3 && container.querySelector('[data-route-loading]'); attempt += 1) {
      await act(async () => { await vi.dynamicImportSettled() })
    }
    expect(container.querySelector('[data-route-loading]')).toBeNull()
  }
  const fill = async (id: string, value: string) => {
    const input = document.querySelector(id) as HTMLInputElement
    await act(async () => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value); input.dispatchEvent(new Event('input', { bubbles: true })) })
  }
  const submit = async (id: string) => { await act(async () => document.querySelector(id)!.closest('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))) }
  const cleanup = async () => { await act(async () => root.unmount()); container.remove() }
  return { container, click, fill, submit, cleanup }
}
const closed = { state: 'closed', role: '', requestId: '', deviceId: '', operatorId: '', scope: '', host: '', port: 3002, received: 0, lastKind: '', message: '' }
const fixtureCode = `RD1.${'a'.repeat(59)}.${'b'.repeat(22)}`

it('authorizes the full profile in one action, keeps the terminal visible and hides paired details', async () => {
  native()
  vi.useFakeTimers()
  let status = 'off'
  const client = { clientName: 'Cliente de teste', mode: 'local' }
  let permissions = { systemInfo: false, processesRead: false, processesManage: false, filesRead: false, filesWrite: false, screenView: false, inputControl: false, executeCatalog: false }
  const monitors = [{ id: 17, name: 'Monitor principal', width: 1920, height: 1080, is_primary: true }, { id: 19, name: 'Monitor secundário', width: 1280, height: 720, is_primary: false }]
  const snapshot = () => ({ sessionId: 'test-session', active: true, client, permissions, approvedMonitors: permissions.screenView ? [17, 19] : [],
    selectedMonitor: permissions.screenView ? { ...monitors[0], x: 0, y: 0 } : null, remainingSeconds: 1800 })
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'mcp_local_status') return status
    if (command === 'mcp_pc_start') return (status = 'waiting')
    if (command === 'mcp_local_config') return { url: 'http://127.0.0.1:12345/mcp', key: 'masked-fixture' }
    if (command === 'list_monitors') return monitors
    if (command === 'mcp_agent_session_snapshot') return snapshot()
    if (command === 'mcp_agent_grant_permissions') {
      permissions = (args as { permissions: typeof permissions }).permissions
      return snapshot()
    }
    if (command === 'export_mcp_file') return true
    if (command === 'mcp_local_stop') { status = 'off'; return }
    if (command === 'list_host_requests' || command === 'host_consent_status') return []
    return null
  })
  const view = await render()
  try {
    const nav = view.container.querySelector('#primary-navigation')
    expect(nav?.textContent).toContain('Agentes')
    await view.click('Agentes')
    expect(view.container.querySelector('h1')?.textContent).toBe('Agentes')
    const pauseBtn = Array.from(view.container.querySelectorAll('button')).find(b => b.textContent?.includes('Pausar controle')) as HTMLButtonElement
    expect(pauseBtn?.disabled).toBe(true)
    const customBtn = Array.from(view.container.querySelectorAll('button')).find(b => b.textContent?.trim().startsWith('Personalizado'))!
    await act(async () => customBtn.click())
    expect(document.querySelector('aside#custom-permissions-drawer')).not.toBeNull()
    expect(document.querySelector('#custom-permissions-drawer[aria-modal]')).toBeNull()
    await view.click('Salvar escolha')
    expect(view.container.textContent).toContain('Personalizado · aguardando cliente.')
    const fullBtn = () => Array.from(view.container.querySelectorAll('button')).find(b => b.textContent?.trim().startsWith('Completo'))!
    expect(fullBtn().disabled).toBe(false)
    await act(async () => fullBtn().click())
    expect(fullBtn().getAttribute('aria-pressed')).toBe('true')
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_grant_permissions', expect.anything())
    expect(view.container.querySelector('[role="log"]')).not.toBeNull()
    await view.click('Histórico')
    await view.click('Agentes')
    await view.click('Permissões')
    expect(fullBtn().getAttribute('aria-pressed')).toBe('true')
    await view.click('Ligar MCP')
    expect(view.container.textContent).not.toContain('http://127.0.0.1:12345/mcp')
    await view.click('Opções')
    const options = document.getElementById('mcp-pairing-details')!
    expect(options.parentElement).toBe(document.body)
    expect(options.textContent).toContain('http://127.0.0.1:12345/mcp')
    expect(options.textContent).not.toContain('masked-fixture')
    await view.click('Mostrar chave')
    expect(options.textContent).toContain('masked-fixture')
    await act(async () => window.dispatchEvent(new Event('blur')))
    expect(options.textContent).not.toContain('masked-fixture')
    await view.click('VS Code (.json)')
    expect(invoke).toHaveBeenCalledWith('export_mcp_file', { format: 'vs_code' })
    await act(async () => options.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.getElementById('mcp-pairing-details')).toBeNull()
    expect(document.activeElement?.textContent?.trim()).toBe('Opções')
    status = 'paired'
    await act(async () => { await vi.advanceTimersByTimeAsync(1500) })
    expect(fullBtn().disabled).toBe(false)
    expect(view.container.textContent).not.toContain('http://127.0.0.1:12345/mcp')
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_grant_permissions', expect.anything())
    const header = view.container.querySelector('[aria-labelledby="agents-session-title"]')!
    expect(header.textContent).toContain('Aguardando autorização')
    expect(header.textContent).toContain('Autorizar Completo nesta sessão')
    await view.click('Monitores')
    expect(view.container.textContent).not.toContain('Liberar monitor')
    await view.click('Autorizar Completo nesta sessão')
    await view.click('Permissões')
    expect(view.container.textContent).toContain('Perfil ativo: Completo')
    expect(header.querySelector('[aria-label="Resumo da sessão do agente"]')?.textContent)
      .toContain('Monitores2 autorizadosMonitor em focoMonitor principal')
    expect(invoke).toHaveBeenCalledWith('mcp_agent_grant_permissions', {
      permissions: expect.objectContaining({ systemInfo: true, processesRead: true, processesManage: true, screenView: true, inputControl: true, filesWrite: true, executeCatalog: true }),
      allMonitors: true,
      monitorId: null,
      expectedSessionId: 'test-session',
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(4500) })
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'mcp_agent_grant_permissions')).toHaveLength(1)
    await view.click('Opções')
    expect(document.getElementById('mcp-pairing-details')?.textContent).toContain('http://127.0.0.1:12345/mcp')
    await act(async () => view.container.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true })))
    expect(document.getElementById('mcp-pairing-details')).toBeNull()
    await view.click('Monitores')
    expect(view.container.querySelector('[aria-label="Monitores autorizados"]')?.textContent).not.toContain('Liberar monitor')
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_set_monitor_authorization', expect.anything())
    await view.click('Permissões')
    expect(view.container.querySelector('[aria-label="Popup de intenção Computer Use"]')).toBeNull()
    expect(view.container.textContent).not.toContain('Aplicar permissões')
    await view.click('Desligar MCP')
    expect(invoke).not.toHaveBeenCalledWith('mcp_local_stop')
    await view.click('Continuar')
    await view.click('Confirmar ação')
    expect(invoke).toHaveBeenCalledWith('mcp_local_stop')
    expect(nav?.textContent).toContain('Agentes')
  } finally { await view.cleanup() }
})

it('exports local diagnostics while the MCP server is off', async () => {
  native()
  const clipboard = vi.spyOn(window.navigator.clipboard, 'writeText').mockResolvedValue()
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'mcp_local_status') return 'off'
    if (command === 'host_consent_status' || command === 'list_host_requests') return []
    if (command === 'mcp_agent_diagnostics') return {
      appVersion: '0.1.38', sessionActive: false, approvedMonitorCount: 0,
      events: [{ appVersion: '0.1.38', tool: 'remotedesk_screenshot', stage: 'capture',
        code: 'OK', correlationId: 'mcp-fixture', timestampMs: 100, executionMs: 30, authorizationMs: 10 }],
    }
    return null
  })
  const view = await render()
  try {
    await view.click('Agentes')
    await view.click('Copiar diagnóstico')
    const report = JSON.parse(clipboard.mock.calls[0][0])
    expect(report.events[0].correlationId).toBe('mcp-fixture')
    expect(report.timings).toContainEqual({ name: 'Captura', count: 1, p50Ms: 30, p95Ms: 30 })
    expect(view.container.textContent).toContain('Diagnóstico copiado.')
  } finally {
    clipboard.mockRestore()
    await view.cleanup()
  }
})

it('restores profile, monitor and duration after reopening without granting access', async () => {
  native()
  let started = false
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'mcp_local_status') return started ? 'waiting' : 'off'
    if (command === 'mcp_pc_start') { started = true; return 'waiting' }
    if (command === 'list_monitors') return [{ id: 17, name: 'Monitor de teste', width: 1920, height: 1080, is_primary: true }]
    if (command === 'host_consent_status') return []
    return null
  })
  const first = await render()
  try {
    await first.click('Agentes')
    const full = Array.from(first.container.querySelectorAll('button')).find(button => button.textContent?.trim().startsWith('Completo'))!
    await act(async () => full.click())
    await first.click('1 hora')
    await first.click('Monitores')
    await first.click('Selecionar para autorização')
  } finally { await first.cleanup() }

  const reopened = await render()
  try {
    await reopened.click('Agentes')
    expect(reopened.container.textContent).toContain('Perfil salvo: Completo.')
    await reopened.click('Monitores')
    expect(reopened.container.textContent).toContain('Selecionado para autorização')
    await reopened.click('Ligar MCP')
    expect(invoke).toHaveBeenCalledWith('mcp_agent_set_duration', { minutes: 60 })
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_grant_permissions', expect.anything())
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_set_monitor_authorization', expect.anything())
  } finally { await reopened.cleanup() }
})

it('lets the user forget the saved choice and configures MCP continuity independently', async () => {
  native()
  vi.useFakeTimers()
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'mcp_local_status') return 'off'
    if (command === 'mcp_pc_start') return 'waiting'
    if (command === 'host_consent_status') return []
    return null
  })
  const view = await render()
  try {
    await view.click('Agentes')
    const full = Array.from(view.container.querySelectorAll('button')).find(button => button.textContent?.trim().startsWith('Completo'))!
    await act(async () => full.click())
    const remember = view.container.querySelector<HTMLInputElement>('.domus-agent-profile')!
      .closest('.grid')!.parentElement!.querySelector<HTMLInputElement>('input[type=checkbox]')!
    expect(remember.checked).toBe(true)
    await act(async () => remember.click())
    expect(full.getAttribute('aria-pressed')).toBe('true')
    expect(JSON.parse(localStorage.getItem('domus.agent.preferences.v1')!)).toEqual({ remember: false })
    await view.click('Opções')
    const [keep, start] = document.querySelectorAll<HTMLInputElement>('#mcp-pairing-details input[type=checkbox]')
    expect(keep.checked).toBe(true)
    expect(start.checked).toBe(false)
    expect(invoke).not.toHaveBeenCalledWith('mcp_pc_start')
    await act(async () => keep.click())
    expect(invoke).toHaveBeenCalledWith('mcp_set_keep_in_tray', { enabled: false })
    expect(localStorage.getItem('remotedesk.keepMcpInTray')).toBe('false')
    expect(invoke).not.toHaveBeenCalledWith('mcp_pc_start')
    await act(async () => start.click())
    await act(async () => { await vi.advanceTimersByTimeAsync(1) })
    expect(invoke).toHaveBeenCalledWith('mcp_pc_start')
    expect(keep.checked).toBe(false)
    expect(invoke).not.toHaveBeenCalledWith('mcp_agent_grant_permissions', expect.anything())
  } finally { await view.cleanup() }
})

it('shows an OAuth URL separately from the local pairing credentials', async () => {
  native()
  let started = false
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'mcp_pc_start') { started = true; return 'waiting' }
    if (command === 'mcp_local_status') return started ? 'waiting' : 'off'
    if (command === 'mcp_pc_web_url') return started ? 'https://desk.example.invalid/mcp' : null
    if (command === 'mcp_pc_approval_available') return started
    if (command === 'mcp_pc_approval_code') return 'approval-fixture'
    if (command === 'host_consent_status') return []
    return null
  })
  const view = await render()
  try {
    await view.click('Agentes')
    await view.click('Ligar MCP')
    expect(view.container.textContent).not.toContain('https://desk.example.invalid/mcp')
    await view.click('Opções')
    const local = document.querySelector('[aria-labelledby="mcp-pc-title"]')!
    expect(local.textContent).toContain('https://desk.example.invalid/mcp')
    expect(local.textContent).not.toContain('127.0.0.1')
    expect(view.container.textContent).not.toContain('Chave temporária')
    expect(invoke).not.toHaveBeenCalledWith('mcp_pc_approval_code')
    expect(local.textContent).not.toContain('approval-fixture')
    await view.click('Mostrar código OAuth')
    expect(local.textContent).toContain('approval-fixture')
    await act(async () => window.dispatchEvent(new Event('blur')))
    expect(local.textContent).not.toContain('approval-fixture')
  } finally { await view.cleanup() }
})

it('offers the managed tunnel ID as the ChatGPT Web connection value', async () => {
  native()
  const id = `tunnel_${'x'.repeat(32)}`
  let started = false
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'mcp_tunnel_start') { started = true; return }
    if (command === 'mcp_tunnel_status') return started ? { id, running: true } : null
    if (command === 'mcp_local_status') return started ? 'waiting' : 'off'
    if (command === 'host_consent_status') return []
    return null
  })
  const view = await render()
  try {
    await view.click('Agentes')
    await view.click('Opções')
    await view.click('Túnel da OpenAI')
    const web = document.querySelector('[aria-labelledby="mcp-web-title"]')!
    expect(web.textContent).not.toContain('127.0.0.1')
    await view.fill('#mcp-tunnel-id', id)
    await view.fill('#mcp-tunnel-key', 'fixture')
    await view.submit('#mcp-tunnel-id')
    expect(invoke).toHaveBeenCalledWith('mcp_tunnel_start', { id, apiKey: 'fixture' })
    expect(invoke).toHaveBeenCalledWith('open_tunnel_page', { page: 'chat_gpt' })
    expect(web.textContent).toContain(id)
    expect(web.querySelector('input[type="password"]')).toBeNull()
  } finally { await view.cleanup() }
})

it('keeps the tutorial active across navigation and closes it with Escape', async () => {
  const view = await render()
  try {
    await view.click('Abrir tutorial guiado')
    expect(document.body.querySelector('[aria-label="Tutorial guiado"]')).not.toBeNull()
    await view.click('Configurações')
    await view.click('Conexão')
    expect(document.body.querySelector('[aria-label="Tutorial guiado"]')).not.toBeNull()
    await act(async () => document.querySelector('[aria-label="Tutorial guiado"] h2')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(document.body.querySelector('[aria-label="Tutorial guiado"]')).toBeNull()
  } finally { await view.cleanup() }
})

it('keeps a single connection entry in the sidebar and opens provider sign-in inside it', async () => {
  const view = await render()
  try {
    const entry = view.container.querySelector<HTMLButtonElement>('[aria-label="Tipo de atendimento"] button:last-child')
    expect(entry?.textContent).toBe('Prestar suporte')
    await act(async () => entry?.click())
    expect(view.container.querySelector('h1')?.textContent).toBe('Conexão')
    expect(view.container.querySelector('#provider-email')?.closest('[hidden]')).toBeNull()

    const sidebar = view.container.querySelectorAll('#primary-navigation button')
    expect(Array.from(sidebar, button => button.textContent?.trim())).toEqual(['Conexão', 'Histórico', 'Agentes', 'Configurações', 'Sobre'])
    await view.click('Conexão')
    expect(view.container.querySelector('[aria-label="Tipo de atendimento"] [aria-current="page"]')?.textContent).toBe('Receber suporte')
  } finally { await view.cleanup() }
})

it('opens an incoming link for review without redeeming it', async () => {
  native()
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'take_support_invite') return `https://desk.reolicodeapi.com/convite#${fixtureCode}`
    if (command === 'restore_support_host') return null
    return closed
  })
  const view = await render()
  try {
    expect(view.container.querySelector('[aria-label="Tipo de atendimento"] [aria-current="page"]')?.textContent).toBe('Prestar suporte')
    expect(view.container.textContent).toContain('Convite recebido')
    expect(view.container.querySelector('#provider-password')).not.toBeNull()
    expect(invoke).not.toHaveBeenCalledWith('support_operator_call', expect.anything())
    expect(localStorage.getItem('remotedesk.supportMode')).toBeNull()
  } finally { await view.cleanup() }
})

it('continues to fetch pending requests when the host history fails', async () => {
  native()
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'restore_support_host') return { deviceId: 'test-host' }
    if (command === 'support_host_call') throw new Error('test history outage')
    if (command === 'host_consent_status' || command === 'list_host_requests') return []
    return closed
  })
  const view = await render()
  try {
    expect(invoke).toHaveBeenCalledWith('list_host_requests')
    await view.click('Convites e acessos')
    expect(view.container.textContent).toContain('Histórico de convites indisponível')
    await view.click('Pedidos recebidos')
    expect(view.container.textContent).not.toContain('Pedidos indisponíveis')
  } finally { await view.cleanup() }
})

it('defaults to receiving support without account fields and hides provider tools until explicitly enabled', async () => {
  const view = await render()
  try {
    expect(view.container.querySelector('h1')?.textContent).toBe('Conexão')
    expect(view.container.querySelector('nav')?.textContent).not.toContain('Prestar suporte')
    expect(view.container.querySelector('input[type="password"]')).toBeNull()
    expect(view.container.querySelector('nav')?.textContent).not.toContain('Design System')
    const generate = Array.from(view.container.querySelectorAll('button')).find(b => b.textContent === 'Gerar código de acesso')!
    expect(generate.disabled).toBe(true) // browser never simulates a Windows identity
    await view.click('Configurações')
    await view.click('Atendimento e inicialização')
    await act(async () => (view.container.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    expect(localStorage.getItem('remotedesk.supportMode')).toBe('true')
    await view.click('Conexão')
    await view.click('Prestar suporte')
    expect(document.activeElement).toBe(view.container.querySelector('h1'))
    expect(view.container.querySelector('#provider-email')).not.toBeNull()
    expect(invoke).not.toHaveBeenCalled()
  } finally { await view.cleanup() }
})

it('only reads Windows autostart when its settings section is opened', async () => {
  native()
  let completeRead!: (value: boolean) => void
  const registryRead = new Promise<boolean>(resolve => { completeRead = resolve })
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'get_windows_autostart') return registryRead
    if (command === 'set_windows_autostart') return false
    return null
  })
  const view = await render()
  try {
    expect(invoke).not.toHaveBeenCalledWith('get_windows_autostart')
    await view.click('Configurações')
    expect(invoke).not.toHaveBeenCalledWith('get_windows_autostart')
    await view.click('Atendimento e inicialização')
    expect(invoke).toHaveBeenCalledWith('get_windows_autostart')
    const toggle = [...view.container.querySelectorAll('label')]
      .find(label => label.textContent?.includes('Iniciar junto com o Windows'))
      ?.querySelector<HTMLInputElement>('input')
    expect(toggle?.disabled).toBe(true)
    await act(async () => completeRead(true))
    expect(toggle?.checked).toBe(true)
    expect(toggle?.disabled).toBe(false)
    await act(async () => toggle?.click())
    expect(invoke).toHaveBeenCalledWith('set_windows_autostart', { enabled: false })
    expect(toggle?.checked).toBe(false)
  } finally { await view.cleanup() }
})

it('persists the chosen appearance and opens the new invite flow from its section', async () => {
  const view = await render()
  try {
    await view.click('Convites e acessos')
    await view.click('Criar novo convite')
    expect(view.container.querySelector('h1')?.textContent).toBe('Conexão')
    expect(view.container.querySelector('#support-kind')).not.toBeNull()
    await view.click('Configurações')
    const previews = view.container.querySelectorAll('[data-preview-theme]')
    expect(Array.from(previews, preview => preview.getAttribute('data-preview-theme'))).toEqual(['light', 'nexus', 'dark', 'coral', 'carbon', 'steel'])
    await view.click('Claro')
    expect(document.documentElement.dataset.theme).toBe('light')
    expect(localStorage.getItem('remotedesk.theme')).toBe('light')
    for (const [label, value] of [['Coral', 'coral'], ['Carbono', 'carbon'], ['Aço', 'steel']]) {
      await view.click(label)
      expect(document.documentElement.dataset.theme).toBe(value)
      expect(localStorage.getItem('remotedesk.theme')).toBe(value)
    }
  } finally { await view.cleanup() }
  const reopened = await render()
  try {
    expect(document.documentElement.dataset.theme).toBe('steel')
  } finally { await reopened.cleanup() }
})

it('opens context in a compact window and returns keyboard focus when dismissed', async () => {
  vi.stubGlobal('innerWidth', 900)
  const view = await render()
  try {
    const toggle = view.container.querySelector<HTMLButtonElement>('[aria-controls="context-sidebar"]')
    const panel = view.container.querySelector<HTMLElement>('#context-sidebar')
    expect(toggle?.getAttribute('aria-expanded')).toBe('false')
    expect(panel?.hidden).toBe(true)
    await view.click('Contexto')
    expect(toggle?.getAttribute('aria-expanded')).toBe('true')
    expect(panel?.hidden).toBe(false)
    expect(document.activeElement).toBe(panel)
    await act(async () => panel?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })))
    expect(panel?.hidden).toBe(true)
    expect(document.activeElement).toBe(toggle)
  } finally {
    await view.cleanup()
  }
})

it('generates a code through the native boundary without host email/password and requires the recurring warning', async () => {
  native()
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'restore_support_host') return null
    if (command === 'prepare_support_host') return { deviceId: 'host-test', hostname: 'Test Windows', fingerprint: 'f'.repeat(64) }
    if (command === 'support_host_call') return (args as { action: string }).action === 'create'
      ? { id: 'code-test', code: fixtureCode, scope: 'VIEW', mode: 'ONCE', expiresAt: new Date(Date.now() + 600000).toISOString() }
      : { deviceId: 'host-test', codes: [], events: [] }
    if (command === 'host_consent_status' || command === 'list_host_requests') return []
    return closed
  })
  const view = await render()
  try {
    await view.click('Gerar código de acesso')
    expect(invoke).toHaveBeenCalledWith('prepare_support_host', { apiUrl: 'https://desk.reolicodeapi.com' })
    expect(view.container.querySelector('#generated-support-code')).not.toBeNull()
    expect(view.container.textContent).toContain('Convite pronto para enviar')
    expect(view.container.textContent).toContain('Copiar link de convite')
    expect(view.container.querySelector('#generated-support-code')?.closest('[role="status"]')).toBeNull()
    expect(JSON.stringify(localStorage)).not.toContain(fixtureCode)
    expect(view.container.querySelector('#provider-email')).toBeNull()
    await act(async () => {
      view.container.querySelector<HTMLInputElement>('#support-kind input[value="RECURRING"]')!.click()
    })
    const generate = Array.from(view.container.querySelectorAll('button')).find(b => b.textContent === 'Gerar código de acesso')!
    expect(generate.disabled).toBe(true)
    expect(view.container.querySelector('#recurring-invite-help')?.textContent).toContain('Cada atendimento ainda precisa da sua aprovação.')
    await view.click('Fechar aviso')
    expect(generate.disabled).toBe(true)
    await view.click('Revisar e aceitar aviso')
    await act(async () => (view.container.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    expect(generate.disabled).toBe(false)
  } finally { await view.cleanup() }
})

it('waits for explicit host connection after an approved request', async () => {
  native()
  const entry = {
    localStatus: 'APPROVED_TRANSPORT_BLOCKED',
    message: '',
    request: { id: 'approved-host-fixture', operatorId: 'fixture-operator', deviceId: 'fixture-device', scope: 'VIEW', status: 'APPROVED', expiresAt: new Date(Date.now() + 60000).toISOString() },
  }
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'restore_support_host') return { deviceId: 'fixture-device' }
    if (command === 'support_host_call') return { deviceId: 'fixture-device', codes: [], events: [] }
    if (command === 'host_consent_status' || command === 'list_host_requests') return [entry]
    return closed
  })
  const view = await render()
  try {
    expect(invoke).not.toHaveBeenCalledWith('connect_support_host', expect.anything())
    await view.click('Pedidos recebidos')
    await view.click('Conectar atendimento aprovado')
    expect(invoke).toHaveBeenCalledWith('connect_support_host', expect.objectContaining({ requestId: entry.request.id }))
  } finally { await view.cleanup() }
})

it('keeps the request across navigation, polls decisions, and clears provider access when local close fails', async () => {
  vi.useFakeTimers(); native(); localStorage.setItem('remotedesk.supportMode', 'true')
  let status = 'PENDING'
  let finishConnect: ((value: unknown) => void) | undefined
  const request = () => ({ id: 'request-test', deviceId: 'host-test', operatorId: 'operator-test', scope: 'VIEW', status, expiresAt: new Date(Date.now() + 120000).toISOString() })
  vi.mocked(invoke).mockImplementation(async (command, args) => {
    if (command === 'restore_support_host') return null
    if (command === 'support_operator_login') return { accessToken: 'test-only-operator-access', expiresIn: 900, userId: 'operator-test', name: 'Test provider', fingerprint: 'a'.repeat(64) }
    if (command === 'support_operator_call') {
      if ((args as { action: string }).action === 'redeem') return { request: request(), hostname: 'Windows test', mode: 'ONCE', hostPublicKey: 'fixture-public' }
      if ((args as { action: string }).action === 'status') return request()
      return []
    }
    if (command === 'host_consent_status') return []
    if (command === 'connect_support_operator') return new Promise(resolve => { finishConnect = resolve })
    if (command === 'close_relay') throw new Error('fixture-close-failure')
    return closed
  })
  const view = await render()
  try {
    await view.click('Prestar suporte')
    await view.fill('#provider-email', 'operator@example.invalid'); await view.fill('#provider-password', 'test-only-password')
    await view.submit('#provider-email')
    expect(view.container.querySelector('#provider-password')).toBeNull()
    await view.fill('#received-support-code', `https://desk.reolicodeapi.com/convite#${fixtureCode}`)
    await view.submit('#received-support-code')
    expect(invoke).toHaveBeenCalledWith('support_operator_call', expect.objectContaining({ action: 'redeem', code: fixtureCode }))
    expect(view.container.textContent).toContain('Atendimento de Windows test')
    await view.click('Histórico'); await view.click('Conexão'); await view.click('Prestar suporte')
    expect(view.container.textContent).toContain('Atendimento de Windows test')
    expect(vi.mocked(invoke).mock.calls.some(([name, args]) => name === 'support_operator_call' && (args as { action: string }).action === 'audit')).toBe(true)
    await view.click('Computadores autorizados')
    expect(vi.mocked(invoke).mock.calls.some(([name, args]) => name === 'support_operator_call' && (args as { action: string }).action === 'connections')).toBe(true)
    await view.click('Prestar suporte')
    expect(vi.mocked(invoke).mock.calls.filter(([name, args]) => name === 'support_operator_call' && (args as { action: string }).action === 'redeem')).toHaveLength(1)
    status = 'APPROVED'; await act(async () => { await vi.advanceTimersByTimeAsync(3000) })
    expect(invoke).not.toHaveBeenCalledWith('connect_support_operator', expect.anything())
    expect(view.container.textContent).toContain('Aprovado pela pessoa atendida')
    expect(Array.from(view.container.querySelectorAll('button')).find(b => b.textContent === 'Conectar atendimento aprovado')?.disabled).toBe(false)
    await view.click('Conectar atendimento aprovado')
    expect(vi.mocked(invoke).mock.calls.filter(([command]) => command === 'connect_support_operator')).toHaveLength(1)
    const notifications = view.container.querySelector('[aria-label="Notificações"]')
    expect(notifications?.textContent).toContain('Preparando a conexão')
    expect(Array.from(view.container.querySelectorAll('span')).some(node => node.textContent === 'Windows test')).toBe(true)
    const loadingCorrelation = notifications?.querySelector('.font-mono')?.textContent
    expect(loadingCorrelation).toMatch(/Correlação: corr_/)
    expect(finishConnect).toBeTypeOf('function')
    await act(async () => finishConnect?.({ ...closed, state: 'connecting' }))
    expect(notifications?.textContent).toContain('Conexão iniciada')
    expect(notifications?.textContent).not.toContain('Preparando a conexão')
    expect(notifications?.querySelector('.font-mono')?.textContent).toBe(loadingCorrelation)
    await view.click('Fechar notificação')
    expect(view.container.querySelector('[aria-label="Notificações"]')).toBeNull()
    expect(localStorage.getItem('remotedesk.supportMode')).toBe('true')
    expect(JSON.stringify(Object.values(localStorage))).not.toContain('test-only-operator-access')
    await view.click('Sair e encerrar acesso')
    await view.click('Continuar')
    await view.click('Confirmar ação')
    expect(view.container.querySelector('#provider-password')).not.toBeNull()
    expect(view.container.textContent).toContain('fixture-close-failure')
  } finally { await view.cleanup() }
})

it('shows release notes in Updates and keeps server editing out of settings', async () => {
  vi.mocked(fetch).mockResolvedValue({
    ok: true, json: async () => ({ available: false, changelog: [{ version: '0.1.44', changes: ['Exibe notas da versão.'] }] }),
  } as Response)
  const view = await render()
  try {
    await view.click('Configurações')
    expect(view.container.querySelector('[aria-label="Seções de configurações"]')?.textContent).not.toContain('Servidor')
    await view.click('Atualizações')
    expect(view.container.querySelector('#settings-panel')?.textContent).toContain('Exibe notas da versão.')
    expect(fetch).toHaveBeenCalledWith('https://desk.reolicodeapi.com/download/info', expect.objectContaining({ credentials: 'omit' }))
    await view.click('Sobre')
    expect(view.container.querySelector('#about-product')?.textContent).toBe('Ajuda remota com você no controle')
    await view.click('Abrir Conexão')
    expect(view.container.querySelector('h1')?.textContent).toBe('Conexão')
  } finally { await view.cleanup() }
})

it('ignores a late login after provider mode was disabled and re-enabled', async () => {
  native(); localStorage.setItem('remotedesk.supportMode', 'true')
  let complete: (value: unknown) => void = () => {}
  vi.mocked(invoke).mockImplementation(async command => {
    if (command === 'restore_support_host') return null
    if (command === 'host_consent_status') return []
    if (command === 'support_operator_login') return new Promise(resolve => { complete = resolve })
    return closed
  })
  const view = await render()
  try {
    await view.click('Prestar suporte'); await view.fill('#provider-email', 'operator@example.invalid'); await view.fill('#provider-password', 'test-only-password'); await view.submit('#provider-email')
    await view.click('Configurações')
    await view.click('Atendimento e inicialização')
    await act(async () => (view.container.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    expect(view.container.querySelector('nav')?.textContent).not.toContain('Prestar suporte')
    await view.click('Configurações')
    await view.click('Atendimento e inicialização')
    await act(async () => (view.container.querySelector('input[type="checkbox"]') as HTMLInputElement).click())
    await act(async () => complete({ accessToken: 'stale-test-only-token', expiresIn: 900, name: 'Stale operator', userId: 'test-user', fingerprint: 'b'.repeat(64) }))
    expect(view.container.textContent).not.toContain('Stale operator')
    expect(Array.from(view.container.querySelectorAll('button')).some(b => b.textContent === 'Sair e encerrar acesso')).toBe(false)
  } finally { await view.cleanup() }
})
