import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { DesktopTitleBar } from './components/DesktopTitleBar'
import { StartupBoundary, StartupRenderBoundary } from './components/StartupBoundary'
import { hasNativeAgent } from './services/agentPairing'
import './styles/globals.css'

const consentId = new URLSearchParams(window.location.search).get('consent')
const mainWindow = !consentId && hasNativeAgent() ? getCurrentWindow() : null
const appModule = consentId ? null : import('./SupportApp.tsx')
// Loading code does not mount the app or open any privileged IPC.
void appModule?.catch(() => {})
const App = lazy(() => appModule ?? import('./SupportApp.tsx'))
const ConsentPromptWindow = lazy(async () => ({
  default: (await import('./components/ConsentPromptWindow')).ConsentPromptWindow,
}))
performance.mark('remotedesk:frontend-start')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <div className={mainWindow ? 'domus-window-frame' : undefined}>
      {mainWindow && <DesktopTitleBar windowHandle={mainWindow} />}
      <StartupRenderBoundary>
        <Suspense fallback={<main className="p-6" role="status">Abrindo Domus RemoteDesk…</main>}>
          {consentId ? <ConsentPromptWindow id={consentId} /> : <StartupBoundary><App /></StartupBoundary>}
        </Suspense>
      </StartupRenderBoundary>
    </div>
  </React.StrictMode>
)
