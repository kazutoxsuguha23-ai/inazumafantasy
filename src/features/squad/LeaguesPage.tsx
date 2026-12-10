import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { rpc, formatMoney } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'

type League = { id: string; name: string; initial_budget: number; roster_size: number; squads: number; my_squad: string | null }

export function LeaguesPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [leagues, setLeagues] = useState<League[] | null>(null)
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => { rpc<League[]>('open_leagues').then(setLeagues).catch((e) => setError(errorMessage(e))) }, [])

  async function create(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { navigate(`/liga/${await rpc<string>('admin_create_league', { p_name: name })}`) }
    catch (err) { setError(errorMessage(err)); setBusy(false) }
  }

  return (
    <section>
      <h1>Ligas</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {leagues?.length === 0 && <p className="muted">Todavía no hay ligas.{profile?.role === 'admin' ? ' Crea una aquí abajo.' : ' Pídele al administrador que cree una.'}</p>}
      <ul className="list">
        {leagues?.map((l) => (
          <li key={l.id} className="card-row">
            <div>
              <Link to={`/liga/${l.id}`}><strong>{l.name}</strong></Link>
              <div className="muted">{l.squads} equipos · {l.roster_size} cartas iniciales · {formatMoney(l.initial_budget)} de presupuesto · {l.my_squad ? 'ya participas' : 'puedes unirte'}</div>
            </div>
            <Link className="button" to={`/liga/${l.id}`}>Abrir</Link>
          </li>
        ))}
      </ul>
      {profile?.role === 'admin' && (
        <form className="panel" onSubmit={create}>
          <h2>Crear liga</h2>
          <p className="muted">Se crea con los ajustes por defecto y se abre su propia pestaña. El menú completo de personalización llega en la Fase 5.</p>
          <label>Nombre de la liga <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required /></label>
          <button disabled={busy}>Crear liga</button>
        </form>
      )}
    </section>
  )
}
