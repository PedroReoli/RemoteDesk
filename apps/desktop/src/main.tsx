import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './SupportApp.tsx'
import { StartupBoundary } from './components/StartupBoundary'
import './styles/globals.css'

ReactDOM.createRoot(document.getElementById('root') as HTMLElement).render(
  <React.StrictMode>
    <StartupBoundary><App /></StartupBoundary>
  </React.StrictMode>
)
