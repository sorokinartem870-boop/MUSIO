import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import './musio-brand.css'
import MUSIOAuthGate from './MUSIOAuthGate.tsx'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <MUSIOAuthGate />
  </StrictMode>,
)
