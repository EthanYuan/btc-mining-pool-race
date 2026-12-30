import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App.tsx'
import { loadSource } from './lib/mode.ts'
import './styles.css'
import './motion.css'

const source = await loadSource(window.location.search)

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App source={source} />
  </StrictMode>,
)
