import { useEffect, useState } from 'react'
import { Copy, Download, Eye, EyeOff, Plug } from 'lucide-react'
import { getPairingConfig, type useMcpPairing } from '../hooks/useMcpPairing'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

type Pairing = ReturnType<typeof useMcpPairing>
export function McpPairingCard({ pairing }: { pairing: Pairing }) {
  const running = pairing.status !== 'off'
  return (
    <Card as="section" aria-labelledby="mcp-pairing-title">
      <CardHeader>
        <CardTitle id="mcp-pairing-title" className="flex items-center gap-2">
          <Plug className="size-4 text-domus-cyan" aria-hidden="true" /> Pareamento MCP
        </CardTitle>
        <CardDescription>Conecte um cliente MCP para consultar a versão e o estado do RemoteDesk.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <p role="status" className="text-xs text-domus-muted">
          {pairing.status === 'paired' ? 'Ferramentas consultadas pelo cliente MCP.'
            : running ? 'Aguardando um cliente MCP.' : 'Servidor MCP desligado.'}
        </p>
        {running ? <PairingFields pairing={pairing} /> : (
          <Button type="button" disabled={pairing.busy} onClick={() => void pairing.change(true)}>Gerar servidor local</Button>
        )}
        {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        <div className="space-y-2 border-t border-domus-border pt-3">
          <h3 className="text-sm font-semibold">Exportar configuração</h3>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="outline" size="sm" disabled={pairing.busy || !running} onClick={() => void pairing.exportFile('vs_code')}>
              <Download aria-hidden="true" /> VS Code (.json)
            </Button>
            <Button type="button" variant="outline" size="sm" disabled={pairing.busy} onClick={() => void pairing.exportFile('chat_gpt')}>
              <Download aria-hidden="true" /> Túnel do ChatGPT (.ps1)
            </Button>
          </div>
          <p className="text-xs leading-5 text-domus-muted">O VS Code pede a chave ao conectar. Para o ChatGPT Web, execute o assistente do túnel e selecione Túnel ao adicionar um servidor MCP personalizado.</p>
        </div>
      </CardContent>
    </Card>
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
        <Button type="button" size="sm" variant="outline" disabled={pairing.busy} onClick={() => void pairing.change(false)}>Encerrar servidor MCP</Button>
      </div>
      <p className="text-xs leading-5 text-domus-muted">A chave expira após 30 minutos ou ao encerrar o servidor. Use a configuração privada somente no cliente do túnel.</p>
    </div>
  )
}
