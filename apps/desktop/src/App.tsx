import React, { useState } from 'react'
import {
  Monitor,
  ShieldCheck,
  ArrowRight,
  Server,
  Settings,
  HelpCircle,
  Laptop,
} from 'lucide-react'
import type { ConnectionState } from '@remotedesk/shared'

export default function App() {
  const [remoteId, setRemoteId] = useState('')
  const [connectionStatus] = useState<ConnectionState>('idle')

  // Identificador e senha da máquina local (Modo Host)
  const [localId] = useState('849 201 394')
  const [localPassword] = useState('7xK9pL')

  const handleConnect = (e: React.FormEvent) => {
    e.preventDefault()
    if (!remoteId.trim()) return
    alert(`Iniciando conexão segura com a máquina: ${remoteId}`)
  }

  return (
    <div className="flex flex-col h-screen w-screen bg-domus-bg text-domus-ink">
      {/* Header institucional Domus */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-domus-border bg-domus-surface">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-domus-accent flex items-center justify-center font-bold text-domus-on-accent text-xl">
            D
          </div>
          <div>
            <h1 className="font-bold text-base tracking-wide flex items-center gap-2">
              Domus RemoteDesk
              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-domus-paper text-domus-accent font-semibold">
                B2B Support
              </span>
            </h1>
            <p className="text-xs text-domus-muted">Suporte Remoto Seguro & Direto</p>
          </div>
        </div>

        <div className="flex items-center gap-4 text-xs text-domus-muted">
          <div className="flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-full bg-domus-success animate-pulse" />
            <span className="text-domus-ink font-medium">VPS Brasil Online</span>
          </div>
          <button className="p-2 rounded-lg hover:bg-domus-paper text-domus-muted hover:text-domus-ink transition">
            <Settings className="w-4 h-4" />
          </button>
        </div>
      </header>

      {/* Main Body */}
      <main className="flex-1 p-8 grid grid-cols-1 md:grid-cols-2 gap-8 overflow-y-auto max-w-5xl mx-auto w-full items-center">
        {/* Painel Esquerdo: Esta Máquina (Permitir Suporte / Host) */}
        <div className="bg-domus-surface border border-domus-border rounded-2xl p-6 shadow-xl flex flex-col justify-between h-full max-h-[380px]">
          <div>
            <div className="flex items-center gap-2.5 text-domus-accent font-semibold mb-2">
              <Laptop className="w-5 h-5" />
              <h2 className="text-sm uppercase tracking-wider">Permitir Controle Desta Máquina</h2>
            </div>
            <p className="text-xs text-domus-muted mb-6">
              Informe estes dados ao técnico da Domus para liberar a sessão de suporte assistido.
            </p>

            <div className="space-y-4">
              <div>
                <label className="text-xs text-domus-muted block mb-1">Seu ID de Conexão</label>
                <div className="text-2xl font-bold font-mono tracking-widest text-domus-ink bg-domus-paper px-4 py-3 rounded-xl border border-domus-border">
                  {localId}
                </div>
              </div>

              <div>
                <label className="text-xs text-domus-muted block mb-1">Senha de Uso Único</label>
                <div className="text-xl font-bold font-mono tracking-widest text-domus-accent bg-domus-paper px-4 py-3 rounded-xl border border-domus-border">
                  {localPassword}
                </div>
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-domus-border/60 flex items-center justify-between text-xs text-domus-muted">
            <span className="flex items-center gap-1">
              <ShieldCheck className="w-4 h-4 text-domus-success" /> Conexão Criptografada
            </span>
            <span className="text-[11px]">Consentimento Obrigatório</span>
          </div>
        </div>

        {/* Painel Direito: Conectar a Outro Computador (Operador) */}
        <div className="bg-domus-surface border border-domus-border rounded-2xl p-6 shadow-xl flex flex-col justify-between h-full max-h-[380px]">
          <div>
            <div className="flex items-center gap-2.5 text-domus-ink font-semibold mb-2">
              <Monitor className="w-5 h-5 text-domus-accent" />
              <h2 className="text-sm uppercase tracking-wider">Conectar a Outro Computador</h2>
            </div>
            <p className="text-xs text-domus-muted mb-6">
              Digite o ID do cliente ou selecione uma estação no catálogo da Domus.
            </p>

            <form onSubmit={handleConnect} className="space-y-4">
              <div>
                <label className="text-xs text-domus-muted block mb-1">ID da Máquina Remota</label>
                <input
                  type="text"
                  placeholder="Ex: 849 201 394"
                  value={remoteId}
                  onChange={(e) => setRemoteId(e.target.value)}
                  className="w-full bg-domus-paper border border-domus-border focus:border-domus-accent focus:outline-none rounded-xl px-4 py-3 text-lg font-mono tracking-wider text-domus-ink placeholder:text-domus-muted/40"
                />
              </div>

              <button
                type="submit"
                className="w-full bg-domus-accent hover:bg-yellow-400 text-domus-on-accent font-semibold py-3.5 px-4 rounded-xl transition flex items-center justify-center gap-2 text-sm shadow-md"
              >
                Conectar Agora
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>
          </div>

          <div className="pt-4 border-t border-domus-border/60 flex items-center justify-between text-xs text-domus-muted">
            <span className="flex items-center gap-1.5">
              <Server className="w-4 h-4 text-domus-info" /> Catálogo de Clientes Ativo
            </span>
            <button className="text-domus-accent hover:underline flex items-center gap-1 text-[11px]">
              <HelpCircle className="w-3.5 h-3.5" /> Ajuda
            </button>
          </div>
        </div>
      </main>

      {/* Footer / Barra de Status */}
      <footer className="px-6 py-2.5 border-t border-domus-border bg-domus-surface text-[11px] text-domus-muted flex justify-between items-center">
        <span>Domus RemoteDesk v0.1.0 • Arquitetura Tauri 2.0 & React 19</span>
        <span className="capitalize">Status: {connectionStatus}</span>
      </footer>
    </div>
  )
}
