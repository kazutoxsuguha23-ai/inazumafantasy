import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { rpc, formatMoney } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'

type League = { id: string; name: string; initial_budget: number; roster_size: number; squads: number; my_squad: string | null }
type Mine = { id: string; name: string; league_name: string; budget: number; formation: string; card_count: number; team_value: number }

export function SquadsPage() {
  const { profile } = useAuth()
  const navigate = useNavigate()
  const [leagues, setLeagues] = useState<League[]>([])
  const [mine, setMine] = useState<Mine[]>([])
  const [names, setNames] = useState<Record<string, string>>({})
  const [leagueName, setLeagueName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = () => {
    Promise.all([rpc<League[]>('open_leagues'), rpc<Mine[]>('my_squads')])
      .then(([l, m]) => { setLeagues(l); setMine(m) })
      .catch((e) => setError(errorMessage(e)))
  }
  useEffect(load, [])

  async function create(e: FormEvent, league: League) {
    e.preventDefault()
    setBusy(true); setError('')
    try {
      const id = await rpc<string>('create_squad', { p_league: league.id, p_name: names[league.id] ?? '' })
      navigate(`/equipo/${id}`)
    } catch (err) { setError(errorMessage(err)); setBusy(false) }
  }

  async function createLeague(e: FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    try { await rpc('admin_create_league', { p_name: leagueName }); setLeagueName(''); load() }
    catch (err) { setError(errorMessage(err)) }
    setBusy(false)
  }

  return (
    <section>
      <h1>Mi equipo</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {mine.length > 0 && (
        <ul className="list">
          {mine.map((s) => (
            <li key={s.id} className="card-row">
              <div>
                <Link to={`/equipo/${s.id}`}><strong>{s.name}</strong></Link>
                <div className="muted">{s.league_name} · {s.formation} · {s.card_count} jugadores · valor {formatMoney(s.team_value)} · caja {formatMoney(s.budget)}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
      <h2>Ligas abiertas</h2>
      {leagues.length === 0 && <p className="muted">Todavía no hay ligas abiertas.{profile?.role === 'admin' ? ' Crea una aquí abajo.' : ' Pídele al administrador que cree una.'}</p>}
      {leagues.map((l) => (
        <form key={l.id} className="panel" onSubmit={(e) => create(e, l)}>
          <h3>{l.name}</h3>
          <p className="muted">{l.squads} equipos · plantilla inicial al azar de {l.roster_size} cartas · presupuesto {formatMoney(l.initial_budget)}</p>
          {l.my_squad ? <Link to={`/equipo/${l.my_squad}`}>Ver mi equipo en esta liga</Link> : (
            <>
              <label>Nombre de tu equipo
                <input value={names[l.id] ?? ''} maxLength={30} onChange={(e) => setNames({ ...names, [l.id]: e.target.value })} required />
              </label>
              <button disabled={busy}>{busy ? 'Repartiendo cartas…' : 'Crear equipo y recibir plantilla'}</button>
            </>
          )}
        </form>
      ))}
      {profile?.role === 'admin' && (
        <form className="panel" onSubmit={createLeague}>
          <h3>Crear liga (administrador)</h3>
          <p className="muted">Con los ajustes por defecto. El menú completo de personalización llega en la Fase 5.</p>
          <label>Nombre de la liga <input value={leagueName} maxLength={40} onChange={(e) => setLeagueName(e.target.value)} required /></label>
          <button disabled={busy}>Crear liga</button>
        </form>
      )}
    </section>
  )
}
