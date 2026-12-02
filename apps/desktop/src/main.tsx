import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './SupportApp.tsx'
import { ConsentPromptWindow } from './components/ConsentPromptWindow'
import { StartupBoundary } from './components/StartupBoundary'
import './styles/globals.css'

const consentId = new URLSearchParams(window.location.search).get('consent')

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    {consentId ? <ConsentPromptWindow id={consentId} /> : <StartupBoundary><App /></StartupBoundary>}
  </React.StrictMode>
)
