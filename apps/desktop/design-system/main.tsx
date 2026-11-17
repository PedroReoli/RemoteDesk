import React from 'react'
import ReactDOM from 'react-dom/client'
import { DesignSystem } from '../src/components/DesignSystem'
import '../src/styles/globals.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <main className="mx-auto max-w-6xl space-y-6 p-5 md:p-8">
      <header className="space-y-2">
        <p className="text-sm text-domus-muted">Domus RemoteDesk · Ferramentas de desenvolvimento</p>
        <h1 className="text-2xl font-semibold">Galeria de componentes</h1>
        <p className="text-sm text-domus-muted">Site local independente do aplicativo Windows. Exemplos visuais sem acesso a sessões, contas ou captura.</p>
      </header>
      <DesignSystem />
    </main>
  </React.StrictMode>,
)
