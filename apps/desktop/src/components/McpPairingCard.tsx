import { Plug } from 'lucide-react'
import type { useMcpPairing } from '../hooks/useMcpPairing'
import { Button } from './ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from './ui/card'

export function McpPairingCard({ pairing }: { pairing: ReturnType<typeof useMcpPairing> }) {
  const running = pairing.status === 'waiting' || pairing.status === 'paired'
  return (
    <Card as="section" aria-labelledby="mcp-pairing-title">
      <CardHeader>
        <CardTitle id="mcp-pairing-title" className="flex items-center gap-2">
          <Plug className="size-4 text-domus-accent" aria-hidden="true" />
          Pareamento MCP
        </CardTitle>
        <CardDescription>Permite que um cliente MCP consulte a versão e o estado do servidor local.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <p role="status" className="text-xs text-domus-muted">
          {pairing.status === 'paired' ? 'Ferramentas consultadas pelo cliente MCP.'
            : running ? 'Aguardando um cliente MCP.' : 'Servidor MCP desligado.'}
        </p>
        <div className="flex flex-wrap gap-2">
          {!running && <Button type="button" disabled={pairing.busy} onClick={() => void pairing.change(true)}>Gerar servidor local</Button>}
          {running && <>
            <Button type="button" variant="outline" disabled={pairing.busy} onClick={() => void pairing.copy()}>Copiar configuração privada</Button>
            <Button type="button" variant="outline" disabled={pairing.busy} onClick={() => void pairing.change(false)}>Encerrar servidor MCP</Button>
          </>}
        </div>
        {pairing.feedback && <p role="status" className="text-xs text-domus-muted">{pairing.feedback}</p>}
        <details className="text-xs leading-5 text-domus-muted">
          <summary className="w-fit cursor-pointer rounded py-1 font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-domus-accent">Como conectar o ChatGPT</summary>
          <p className="mt-1">Use a configuração privada no cliente do Secure MCP Tunnel da OpenAI. No ChatGPT Web, crie um servidor personalizado em Plugins e selecione o túnel da sua organização.</p>
          <p className="mt-1">A configuração expira em 30 minutos ou ao fechar a janela. Use-a somente no cliente do túnel.</p>
        </details>
      </CardContent>
    </Card>
  )
}
