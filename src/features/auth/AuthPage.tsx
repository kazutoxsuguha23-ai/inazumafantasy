import { useState, type FormEvent } from 'react'
import { useAuth } from './AuthProvider'
import { passwordError, usernameError } from './username'

export function AuthPage() {
  const { signIn, signUp, notice } = useAuth()
  const [mode, setMode] = useState<'login' | 'register'>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [repeat, setRepeat] = useState('')
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)
  const register = mode === 'register'

  async function submit(event: FormEvent) {
    event.preventDefault()
    setError('')
    if (register) {
      const invalid = usernameError(username) ?? passwordError(password)
      if (invalid) return setError(invalid)
      if (password !== repeat) return setError('Las contraseñas no coinciden.')
    }
    setSending(true)
    const failure = await (register ? signUp : signIn)(username, password)
    setSending(false)
    if (failure) return setError(failure)
    setPassword('')
    setRepeat('')
    if (register) setMode('login')
  }

  return (
    <main className="centered">
      <form className="card auth" onSubmit={submit} noValidate>
        <h1 className="brand">Inazuma <span>Fantasy</span></h1>
        <div className="tabs">
          <button type="button" aria-pressed={!register} onClick={() => { setMode('login'); setError('') }}>Entrar</button>
          <button type="button" aria-pressed={register} onClick={() => { setMode('register'); setError('') }}>Crear cuenta</button>
        </div>

        {notice && <p className="message info" role="status">{notice}</p>}

        <label>
          Usuario
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username"
            autoCapitalize="none" spellCheck={false} maxLength={20} required />
        </label>
        <label>
          Contraseña
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={register ? 'new-password' : 'current-password'} required />
        </label>
        {register && (
          <label>
            Repite la contraseña
            <input type="password" value={repeat} onChange={(e) => setRepeat(e.target.value)} autoComplete="new-password" required />
          </label>
        )}

        {error && <p className="message error" role="alert">{error}</p>}
        <button className="primary" disabled={sending || !username || !password}>
          {sending ? 'Un momento…' : register ? 'Crear cuenta' : 'Entrar'}
        </button>
      </form>
    </main>
  )
}
