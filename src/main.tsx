import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import Logistics from './warehouse/Logistics'
const Legacy = lazy(() => import('./App'))
const legacy = new URLSearchParams(location.search).get('v') === '1'
document.documentElement.className = 'dark'
if (legacy) {
  document.title = 'RiskEngine | Human-Supervised Crisis Orchestration'
}
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {legacy ? <Suspense fallback="Opening command center…"><Legacy /></Suspense> : <Logistics />}
  </StrictMode>,
)
