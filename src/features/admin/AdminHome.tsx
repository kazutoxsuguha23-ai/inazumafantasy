import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'

type Stats = { users: Record<string, number>; leagues: number; seasons_running: number; matches_played: number; matches_pending: number; cards: number; cards_manual: number; teams: number; audit_last_24h: number }

export function AdminHome() {
  const [s, setS] = useState<Stats | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => { rpc<Stats>('admin_stats').then(setS).catch((e) => setErr(errorMessage(e))) }, [])
  if (err) return <p className="error" role="alert">{err}</p>
  if (!s) return <p>Cargando…</p>
  const tiles: [string, number | string, string?][] = [
    ['Cuentas pendientes', s.users.pending ?? 0, '/admin/usuarios'], ['Cuentas activas', s.users.active ?? 0, '/admin/usuarios'], ['Cuentas bloqueadas', s.users.blocked ?? 0, '/admin/usuarios'],
    ['Ligas', s.leagues, '/admin/ligas'], ['Temporadas en curso', s.seasons_running, '/admin/ligas'], ['Partidos jugados', s.matches_played], ['Partidos pendientes', s.matches_pending],
    ['Cartas activas', s.cards, '/admin/catalogo'], ['Cartas manuales', s.cards_manual, '/admin/catalogo'], ['Equipos jugables', s.teams], ['Acciones de admin (24 h)', s.audit_last_24h, '/admin/auditoria'],
  ]
  return (
    <>
      <div className="stat-tiles">
        {tiles.map(([label, n, to]) => (
          <div key={label} className="panel stat-tile">{to ? <Link to={to}><strong>{n}</strong><span>{label}</span></Link> : <><strong>{n}</strong><span>{label}</span></>}</div>
        ))}
      </div>
      <p className="muted">Desde aquí gestionas cuentas, ligas, el catálogo (cartas, versiones, equipos y técnicas) y revisas todo lo que se ha hecho. Para forzar jornadas o partidos, entra en la liga → Partidos.</p>
    </>
  )
}
