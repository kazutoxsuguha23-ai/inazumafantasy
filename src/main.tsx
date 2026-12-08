import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { HashRouter } from 'react-router-dom'
import { App } from './app/App'
import { AuthProvider } from './features/auth/AuthProvider'
import { configured } from './lib/supabase'
import './styles/global.css'

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    {configured ? (
      <HashRouter>
        <AuthProvider>
          <App />
        </AuthProvider>
      </HashRouter>
    ) : (
      <main className="centered">
        <div className="card">
          <h1>Falta la configuración</h1>
          <p>Añade VITE_SUPABASE_URL y VITE_SUPABASE_PUBLISHABLE_KEY en las variables del repositorio y vuelve a publicar.</p>
        </div>
      </main>
    )}
  </StrictMode>,
)
