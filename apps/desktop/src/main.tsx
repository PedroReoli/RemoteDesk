import React, { lazy, Suspense } from 'react'
import ReactDOM from 'react-dom/client'
import { StartupBoundary } from './components/StartupBoundary'
import './styles/globals.css'

const consentId = new URLSearchParams(window.location.search).get('consent')
const App = lazy(() => import('./SupportApp.tsx'))
const ConsentPromptWindow = lazy(async () => ({
  default: (await import('./components/ConsentPromptWindow')).ConsentPromptWindow,
}))
performance.mark('remotedesk:frontend-start')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <Suspense fallback={<main className="p-6" role="status">Abrindo Domus RemoteDesk…</main>}>
      {consentId ? <ConsentPromptWindow id={consentId} /> : <StartupBoundary><App /></StartupBoundary>}
    </Suspense>
  </React.StrictMode>
)
