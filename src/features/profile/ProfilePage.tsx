import { useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'
import { passwordError } from '../auth/username'

type Result = { ok: boolean; text: string } | null
const Message = ({ result }: { result: Result }) =>
  result && <p className={`message ${result.ok ? 'info' : 'error'}`} role="status">{result.text}</p>

export function ProfilePage() {
  const { profile, refresh } = useAuth()
  const [name, setName] = useState(profile?.display_name ?? '')
  const [password, setPassword] = useState('')
  const [nameResult, setNameResult] = useState<Result>(null)
  const [passwordResult, setPasswordResult] = useState<Result>(null)

  async function saveName(event: FormEvent) {
    event.preventDefault()
    const { error } = await supabase.rpc('update_my_profile', { p_display_name: name })
    if (error) return setNameResult({ ok: false, text: errorMessage(error) })
    await refresh().catch(() => {})
    setNameResult({ ok: true, text: 'Nombre guardado.' })
  }

  async function savePassword(event: FormEvent) {
    event.preventDefault()
    const invalid = passwordError(password)
    if (invalid) return setPasswordResult({ ok: false, text: invalid })
    const { error } = await supabase.auth.updateUser({ password })
    if (error) return setPasswordResult({ ok: false, text: errorMessage(error) })
    setPassword('')
    setPasswordResult({ ok: true, text: 'Contraseña cambiada.' })
  }

  return (
    <>
      <h1>Perfil</h1>
      <p>Usuario: <strong>{profile?.username}</strong></p>
      <form className="card" onSubmit={saveName}>
        <label>
          Nombre visible
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} />
        </label>
        <Message result={nameResult} />
        <button className="primary">Guardar nombre</button>
      </form>
      <form className="card" onSubmit={savePassword} noValidate>
        <label>
          Nueva contraseña
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
        </label>
        <Message result={passwordResult} />
        <button className="primary" disabled={!password}>Cambiar contraseña</button>
      </form>
    </>
  )
}
