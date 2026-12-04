import { useEffect, useRef, useState } from 'react'
import { Copy, Download, Eye, EyeOff, Plug, Power, Settings2 } from 'lucide-react'
import { getApprovalCode, getPairingConfig, type useMcpPairing } from '../hooks/useMcpPairing'
import { Button } from './ui/button'
import { Card, CardContent, CardTitle } from './ui/card'
import { Badge } from './ui/badge'
import { ConfirmAction } from './ui/confirm-action'
import { Input } from './ui/input'
import { Label } from './ui/label'

type Pairing = ReturnType<typeof useMcpPairing>
export function McpPairingCard({ pairing }: { pairing: Pairing }) {
  const running = pairing.status !== 'off'
  const paired = pairing.status === 'paired'
  const [showConnectionDetails, setShowConnectionDetails] = useState(false)
  const [mode, setMode] = useState<'pc' | 'tunnel'>('pc')
  const visibleMode = running ? (pairing.tunnel || mode === 'tunnel' && !pairing.webUrl ? 'tunnel' : 'pc') : mode
  const tunnelForm = useRef<HTMLFormElement>(null)
  const keyInput = useRef<HTMLInputElement>(null)
  return (
    <Card as="section" aria-labelledby="mcp-pairing-title" className="shadow-none">
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <CardTitle id="mcp-pairing-title" className="flex items-center gap-2">
            <Plug className="size-4 text-domus-accent" aria-hidden="true" /> Pareamento MCP
          </CardTitle>
          <Badge variant={paired ? 'success' : 'neutral'}>
            {paired ? 'Conectado' : running ? 'Aguardando cliente' : 'Desligado'}
          </Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {running ? <ConfirmAction size="sm" variant="danger" disabled={pairing.busy} heading="Desligar MCP?" consequence="O servidor será desligado. O cliente perderá a conexão e as permissões desta sessão." onConfirm={() => { setShowConnectionDetails(false); void pairing.change(false) }}>
            <Power aria-hidden="true" /> Desligar MCP
          </ConfirmAction> : <Button type="button" size="sm" disabled={pairing.busy} onClick={() => {
            if (mode === 'tunnel') {
              if (tunnelForm.current) tunnelForm.current.requestSubmit()
              else setShowConnectionDetails(true)
            }
            else void pairing.change(true)
          }}><Power aria-hidden="true" /> Ligar MCP</Button>}
          <Button type="button" size="sm" variant="outline" aria-expanded={showConnectionDetails} aria-controls="mcp-pairing-details" onClick={() => setShowConnectionDetails(open => !open)}>
            <Settings2 aria-hidden="true" /> Opções
          </Button>
        </div>
      </div>
      <div id="mcp-pairing-details" hidden={!showConnectionDetails}>
      {showConnectionDetails && <CardContent className="domus-motion-enter space-y-3 border-t border-domus-border pt-4">
        {!running && <fieldset disabled={pairing.busy} className="flex flex-wrap gap-2">
          <legend className="sr-only">Modo de conexão MCP</legend>
          <Button type="button" size="sm" aria-pressed={mode === 'pc'} variant={mode === 'pc' ? 'secondary' : 'outline'} onClick={() => setMode('pc')}>Servidor neste PC</Button>
          <Button type="button" size="sm" aria-pressed={mode === 'tunnel'} variant={mode === 'tunnel' ? 'secondary' : 'outline'} onClick={() => setMode('tunnel')}>Túnel da OpenAI</Button>
        </fieldset>}
        {!running && visibleMode === 'pc' && <p className="text-sm text-domus-muted">Ao ligar o MCP, o endereço e o código OAuth aparecem aqui se o acesso Web estiver configurado.</p>}
        {running && visibleMode === 'pc' && <section className="space-y-3 rounded-xl border border-domus-border p-4" aria-labelledby="mcp-pc-title">
          <h3 id="mcp-pc-title" className="text-sm font-semibold">{pairing.webUrl ? 'Endereço HTTPS para o ChatGPT Web' : 'Conexão local'}</h3>
          {pairing.webUrl && <>
            <code className="block break-all">{pairing.webUrl}</code>
            <div className="flex flex-wrap gap-2">
              <Button type="button" variant="outline" onClick={() => void pairing.copyWebUrl()}>Copiar URL HTTPS</Button>
              <Button type="button" onClick={() => void pairing.prepareChatGpt()}>Copiar URL e abrir Plugins</Button>
            </div>
            <p className="text-xs leading-5 text-domus-muted">Adicione um servidor MCP personalizado. Em Conexão, escolha <strong>URL do servidor</strong>, cole o endereço e selecione <strong>OAuth</strong>.</p>
            {pairing.approvalAvailable && <OAuthCode copy={pairing.copyApprovalCode} />}
          </>}
          {!pairing.webUrl && <p className="text-sm text-domus-muted">O endereço HTTPS ainda não foi configurado neste processo. Use Clientes locais para conectar neste Windows.</p>}
        </section>}
        {visibleMode === 'tunnel' && <section id="mcp-tunnel-panel" className="space-y-3 rounded-xl border border-domus-border p-4" aria-labelledby="mcp-web-title">
          <h3 id="mcp-web-title" className="text-sm font-semibold">Túnel da OpenAI para ChatGPT Web</h3>
          <p className="text-xs leading-5 text-domus-muted">Use um Secure MCP Tunnel da sua organização. O RemoteDesk inicia o cliente oficial da OpenAI no Windows e encaminha as consultas pelo túnel.</p>
          {pairing.tunnel?.running ? (
            <div className="flex flex-wrap items-center gap-2">
              <code className="break-all">{pairing.tunnel.id}</code>
              <Button type="button" variant="outline" onClick={() => void pairing.copyTunnelId()}>Copiar ID do túnel</Button>
              <Button type="button" onClick={() => void pairing.openTunnelPage('chat_gpt')}>Abrir Plugins no ChatGPT</Button>
            </div>
          ) : (
            <form ref={tunnelForm} className="space-y-3" onSubmit={event => {
              event.preventDefault()
              const id = new FormData(event.currentTarget).get('tunnel-id')
              const key = keyInput.current?.value ?? ''
              if (keyInput.current) keyInput.current.value = ''
              if (typeof id === 'string' && key) void pairing.connectTunnel(id, key)
            }}>
              {pairing.tunnel && <p role="status" className="text-xs text-domus-muted">O cliente do túnel encerrou. Confira o ID, a chave e as permissões antes de tentar novamente.</p>}
              <Label htmlFor="mcp-tunnel-id">ID do túnel</Label>
              <Input id="mcp-tunnel-id" name="tunnel-id" placeholder="tunnel_…" autoComplete="off" maxLength={44} required />
              <Label htmlFor="mcp-tunnel-key">Chave de execução do túnel</Label>
              <Input ref={keyInput} id="mcp-tunnel-key" type="password" autoComplete="off" maxLength={512} required />
              <div className="flex flex-wrap gap-2">
                <Button type="submit" disabled={pairing.busy || !!pairing.webUrl}>Iniciar e abrir ChatGPT</Button>
                <Button type="button" variant="outline" onClick={() => void pairing.openTunnelPage('platform')}>Configurar túnel na OpenAI</Button>
              </div>
            </form>
          )}
          <p className="text-xs leading-5 text-domus-muted">No ChatGPT, escolha <strong>Túnel</strong> em Conexão, cole o ID e selecione <strong>Sem autenticação</strong>. A autorização do túnel e a chave local continuam sendo exigidas.</p>
        </section>}
        {visibleMode === 'pc' && running && !pairing.webUrl && <details className="space-y-3 border-t border-domus-border pt-3">
          <summary className="cursor-pointer text-sm font-semibold">Clientes locais e exportação manual</summary>
          <p className="text-xs leading-5 text-domus-muted">O endereço 127.0.0.1 só funciona neste Windows. Use-o em um cliente local ou como destino do assistente manual do túnel.</p>
          {running && !pairing.webUrl && <PairingFields pairing={pairing} />}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={pairing.busy || !running || !!pairing.webUrl} onClick={() => void pairing.exportFile('vs_code')}>
              <Download aria-hidden="true" /> VS Code (.json)
            </Button>
          </div>
          <p className="text-xs leading-5 text-domus-muted">O VS Code pede a chave temporária ao conectar.</p>
        </details>}
        {visibleMode === 'tunnel' && <Button type="button" variant="ghost" size="sm" disabled={pairing.busy} onClick={() => void pairing.exportFile('chat_gpt')}>
          <Download aria-hidden="true" /> Exportar assistente manual do túnel
        </Button>}
      </CardContent>}
      </div>
    </Card>
  )
}

function OAuthCode({ copy }: { copy: () => Promise<void> }) {
  const [visible, setVisible] = useState(false)
  const [code, setCode] = useState('')
  useEffect(() => {
    function hide() { setVisible(false); setCode('') }
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])
  useEffect(() => {
    if (!visible) return
    let active = true
    void getApprovalCode().then(value => { if (active) setCode(value) }).catch(() => {
      if (active) setVisible(false)
    })
    return () => { active = false }
  }, [visible])
  return (
    <div className="space-y-2 rounded-xl border border-domus-border p-3">
      <h4 className="text-xs font-semibold">Código de autorização OAuth</h4>
      <p className="text-xs leading-5 text-domus-muted">Quando o ChatGPT abrir a página do Domus RemoteDesk, cole este código para permitir a consulta de versão e estado.</p>
      <div className="flex flex-wrap items-center gap-2">
        <code className="min-w-0 break-all text-xs">{visible ? code || 'Carregando…' : <span aria-label="Código oculto">••••••••••••••••</span>}</code>
        <Button type="button" size="icon" variant="ghost" aria-label={visible ? 'Ocultar código OAuth' : 'Mostrar código OAuth'} onClick={() => { setCode(''); setVisible(!visible) }}>
          {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => void copy()}><Copy aria-hidden="true" /> Copiar código OAuth</Button>
      </div>
    </div>
  )
}

function PairingFields({ pairing }: { pairing: Pairing }) {
  const [url, setUrl] = useState('')
  const [key, setKey] = useState('')
  const [error, setError] = useState('')
  const [revealed, setRevealed] = useState(false)
  useEffect(() => {
    let live = true
    void getPairingConfig().then(config => { if (live) setUrl(config.url) }).catch(() => {})
    return () => { live = false }
  }, [])
  useEffect(() => {
    function hide() { setRevealed(false); setKey('') }
    window.addEventListener('blur', hide)
    return () => window.removeEventListener('blur', hide)
  }, [])
  useEffect(() => {
    if (!revealed) return
    let live = true
    void getPairingConfig().then(config => { if (live) setKey(config.key) }).catch(() => {
      if (live) { setRevealed(false); setError('A chave já expirou.') }
    })
    return () => { live = false }
  }, [revealed])
  return (
    <div className="space-y-3">
      <dl className="space-y-3 rounded-xl border border-domus-border p-3">
        <div>
          <dt className="text-xs font-semibold">Endereço local</dt>
          <dd className="mt-1 flex items-center justify-between gap-2">
            <code className="min-w-0 break-all text-xs text-domus-muted">{url || 'Carregando endereço…'}</code>
            <Button type="button" size="icon" variant="ghost" aria-label="Copiar endereço" title="Copia apenas o endereço local do servidor MCP." onClick={() => void pairing.copy('url')}><Copy aria-hidden="true" /></Button>
          </dd>
        </div>
        <div>
          <dt className="text-xs font-semibold">Chave temporária</dt>
          <dd className="mt-1 flex items-center justify-between gap-2">
            <code className="min-w-0 break-all text-xs text-domus-muted">{revealed ? key || 'Carregando…' : <span aria-label="Chave oculta">••••••••••••••••</span>}</code>
            <span className="flex items-center">
              <Button type="button" size="icon" variant="ghost" aria-label={revealed ? 'Ocultar chave' : 'Mostrar chave'} title={revealed ? 'Oculta a chave temporária.' : 'Exibe a chave temporária do pareamento.'} onClick={() => {
                setError('')
                if (revealed) setKey('')
                setRevealed(!revealed)
              }}>{revealed ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}</Button>
              <Button type="button" size="icon" variant="ghost" aria-label="Copiar chave" title="Copia a chave para colar em um cliente MCP local." onClick={() => void pairing.copy('key')}><Copy aria-hidden="true" /></Button>
            </span>
          </dd>
        </div>
      </dl>
      {error && <p role="alert" className="text-xs text-domus-muted">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" variant="outline" disabled={pairing.busy} onClick={() => void pairing.copy()}>Copiar configuração privada</Button>
      </div>
      <p className="text-xs leading-5 text-domus-muted">A chave expira após 30 minutos ou ao encerrar o servidor. Use a configuração privada somente no cliente do túnel.</p>
    </div>
  )
}
