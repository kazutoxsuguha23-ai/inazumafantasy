import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { rpc, formatMoney } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { SettingsForm, type Cfg } from './SettingsForm'

type League = { id: string; name: string; status: string; initial_budget: number; roster_size: number; squads: number; max_players: number; is_owner: boolean; my_squad: string | null }

export function LeaguesPage() {
  const navigate = useNavigate()
  const [leagues, setLeagues] = useState<League[] | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [code, setCode] = useState('')
  const [joinName, setJoinName] = useState('')
  const [name, setName] = useState('')
  const [squadName, setSquadName] = useState('')

  useEffect(() => { rpc<League[]>('open_leagues').then(setLeagues).catch((e) => setError(errorMessage(e))) }, [])

  async function run(fn: () => Promise<string>) {
    setBusy(true); setError('')
    try { navigate(`/liga/${await fn()}`) } catch (err) { setError(errorMessage(err)); setBusy(false) }
  }
  const join = (e: FormEvent) => { e.preventDefault(); void run(() => rpc<string>('join_league', { p_code: code, p_name: joinName })) }
  const create = (s: Cfg) => run(() => rpc<string>('create_league', { p_name: name, p_squad_name: squadName, p_settings: s }))

  return (
    <section>
      <h1>Ligas</h1>
      {error && <p className="error" role="alert">{error}</p>}
      {leagues?.length === 0 && <p className="muted">Todavía no estás en ninguna liga. Únete con un código o crea la tuya.</p>}
      <ul className="list">
        {leagues?.map((l) => (
          <li key={l.id} className="card-row">
            <div>
              <Link to={`/liga/${l.id}`}><strong>{l.name}</strong></Link>{l.is_owner && <em className="badge">Creador</em>}{l.status === 'closed' && <em className="badge">Cerrada</em>}
              <div className="muted">{l.squads}/{l.max_players} equipos · {l.roster_size} cartas iniciales · {formatMoney(l.initial_budget)} · {l.my_squad ? 'participas' : 'aún sin equipo'}</div>
            </div>
            <Link className="button" to={`/liga/${l.id}`}>Abrir</Link>
          </li>
        ))}
      </ul>
      <form className="panel" onSubmit={join}>
        <h2>Unirme con un código</h2>
        <p className="muted">Pídele el código de 6 letras al creador de la liga.</p>
        <label>Código <input value={code} maxLength={6} onChange={(e) => setCode(e.target.value.toUpperCase())} required /></label>
        <label>Nombre de tu equipo <input value={joinName} maxLength={30} onChange={(e) => setJoinName(e.target.value)} required /></label>
        <button disabled={busy}>Unirme y recibir plantilla</button>
      </form>
      <div className="panel">
        <h2>Crear una liga</h2>
        <p className="muted">Tú decides todas las reglas. Se crea con un código para invitar a tus amigos (hasta 5 ligas por persona).</p>
        <label>Nombre de la liga <input value={name} maxLength={40} onChange={(e) => setName(e.target.value)} required /></label>
        <label>Nombre de tu equipo <input value={squadName} maxLength={30} onChange={(e) => setSquadName(e.target.value)} required /></label>
        <SettingsForm initial={{}} label="Crear liga y recibir plantilla" busy={busy || !name.trim() || !squadName.trim()} onSubmit={create} />
      </div>
    </section>
  )
}
