import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { errorMessage } from '../../lib/errors'
import { rpc, type TeamRow } from '../../lib/catalog'
import { Credits, Portrait, useDebounced } from './parts'

export function TeamsPage() {
  const [text, setText] = useState('')
  const q = useDebounced(text)
  const [onlyReady, setOnlyReady] = useState(false)
  const [teams, setTeams] = useState<TeamRow[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    rpc<TeamRow[]>('catalog_teams', { p_search: q || null, p_only_ready: onlyReady }).then((t) => { setTeams(t); setError('') }).catch((e) => setError(errorMessage(e)))
  }, [q, onlyReady])

  return (
    <>
      <h1>Equipos oficiales</h1>
      <p>Solo los equipos con al menos 11 personajes y un portero pueden jugar partidos.</p>
      <div className="filters">
        <label className="filter wide">Buscar<input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre del equipo" /></label>
        <label className="check"><input type="checkbox" checked={onlyReady} onChange={(e) => setOnlyReady(e.target.checked)} /> Solo los que juegan partidos</label>
      </div>
      {error && <p className="message error" role="alert">{error}</p>}
      {!teams && !error && <p>Cargando…</p>}
      <ul className="grid">
        {teams?.map((t) => (
          <li key={t.id}>
            <Link to={`/personajes?team=${t.id}`} className="tile">
              <Portrait url={t.image_url} name={t.name} />
              <strong>{t.name}</strong>
              <span className="meta">{t.character_count} personajes · {t.goalkeeper_count} porteros</span>
              <span className={`badge ${t.is_ready ? 'active' : 'pending'}`}>{t.is_ready ? 'Juega partidos' : 'Incompleto'}</span>
            </Link>
          </li>
        ))}
      </ul>
      {teams && !teams.length && <p>No hay equipos con ese nombre.</p>}
      <Credits />
    </>
  )
}
