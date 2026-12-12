import { setLang } from '../../main/desktop/i18n'
import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import { api } from './api'
import './index.css'

// The language is known before the first paint, so the UI never flashes in the other one
void api.settings.get.query().then(({ settings }) => {
  setLang(settings.language)
  document.documentElement.lang = settings.language
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>
  )
})
