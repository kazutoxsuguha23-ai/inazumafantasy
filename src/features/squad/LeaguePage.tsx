import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useLive } from '../../lib/live'
import { Link, NavLink, Outlet, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { SquadView } from './SquadPage'
import { SettingsForm } from './SettingsForm'
import { useMarket, useNow, type MarketCtx } from '../market/useMarket'
import { useTrades, type TradesCtx } from '../trades/useTrades'

export type LeagueDetail = {
  league: { id: string; name: string; status: string; initial_budget: number; roster_size: number; invite_code: string | null; is_owner: boolean; cfg: Record<string, any> }
  my_squad: string | null
  members: { squad_id: string; squad_name: string; player: string; is_me: boolean; cards: number; team_value: number }[]
  cards_owned: number; cards_free: number
}
export type Ctx = { d: LeagueDetail; reload: () => void; market: MarketCtx; now: number; trades: TradesCtx; tick: number }

/** Marco de una liga: su propia zona con pestañas. */
export function LeagueLayout() {
  const { id = '' } = useParams()
  const [d, setD] = useState<LeagueDetail | null>(null)
  const [error, setError] = useState('')
  const navigate = useNavigate()
  const loaded = useRef(false)
  // Si la liga ya no existe (la borraron) o te echaron, se vuelve a la lista de ligas.
  const reload = useCallback(() => {
    rpc<LeagueDetail>('league_detail', { p_league: id }).then((x) => { loaded.current = true; setD(x) })
      .catch((e) => { if (loaded.current) navigate('/ligas', { replace: true }); else setError(errorMessage(e)) })
  }, [id, navigate])
  useEffect(reload, [reload])
  const [tick, setTick] = useState(0)

  const market = useMarket(id, Boolean(d?.my_squad))
  const now = useNow()
  const trades = useTrades(id, Boolean(d?.my_squad))
  // Cualquier cambio en la liga (dinero, cartas, equipos, ajustes, borrado…) se refleja a todos a la vez, sin refrescar.
  useLive(`liga-${id}`, [{ table: 'league_events', filter: `league_id=eq.${id}` }], (deleted) => {
    if (deleted) { navigate('/ligas', { replace: true }); return }
    reload(); market.load(); setTick((t) => t + 1)
  }, Boolean(id))
  const incoming = trades.list.filter((t) => t.status === 'pending' && t.direction === 'in').length
  const asked = useRef(new Set<string>())
  const st = market.s
  // Cuando una puja o el ciclo del mercado llegan a cero, se pide el estado: el servidor las cierra y reparte.
  useEffect(() => {
    if (!st) return
    const keys = st.cards.filter((o) => o.auction && new Date(o.auction.ends_at).getTime() <= now).map((o) => o.listing_id)
    if (new Date(st.next_refresh_at).getTime() <= now) keys.push('refresh:' + st.next_refresh_at)
    const fresh = keys.filter((k) => !asked.current.has(k))
    if (fresh.length) { fresh.forEach((k) => asked.current.add(k)); setTimeout(market.load, 1500) }
  }, [now, st, market.load])
  const pending = st ? st.cards.filter((o) => o.auction && !o.auction.top_is_me).length : 0

  if (!d) return <section>{error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>}</section>
  return (
    <section>
      <p><Link to="/ligas">← Todas las ligas</Link></p>
      <h1>{d.league.name}</h1>
      <nav className="tabs" aria-label="Zona de la liga">
        <NavLink to="" end>Resumen</NavLink>
        <NavLink to="equipo">Mi equipo</NavLink>
        <NavLink to="mercado">Mercado</NavLink>
        <NavLink to="pujas">{pending > 0 && <span className="tab-badge" aria-label={`${pending} pujas abiertas`}>{pending}</span>}Pujas</NavLink>
        <NavLink to="tecnicas">Técnicas</NavLink>
        <NavLink to="economia">Economía</NavLink>
        <NavLink to="clasificacion">Clasificación</NavLink>
        <NavLink to="intercambios">{incoming > 0 && <span className="tab-badge" aria-label={`${incoming} propuestas`}>{incoming}</span>}Intercambios</NavLink>
        <NavLink to="partidos">Partidos</NavLink>
      </nav>
      <Outlet context={{ d, reload, market, now, trades, tick } satisfies Ctx} />
    </section>
  )
}

export function LeagueSummary() {
  const { d, reload } = useOutletContext<Ctx>()
  const navigate = useNavigate()
  const [msg, setMsg] = useState('')
  const [editing, setEditing] = useState(false)
  const L = d.league
  async function act(fn: () => Promise<unknown>, ok = '') {
    setMsg('')
    try { await fn(); if (ok) setMsg(ok); reload() } catch (err) { setMsg(errorMessage(err)) }
  }
  async function leave() {
    if (!confirm('¿Salir de la liga? Tus cartas volverán al fondo libre y perderás tu equipo.')) return
    try { await rpc('league_leave', { p_league: L.id }); navigate('/ligas') } catch (err) { setMsg(errorMessage(err)) }
  }
  async function remove() {
    if (!confirm('¿Borrar la liga entera con todos sus equipos? No se puede deshacer.')) return
    try { await rpc('league_delete', { p_league: L.id }); navigate('/ligas') } catch (err) { setMsg(errorMessage(err)) }
  }
  return (
    <>
      {L.invite_code && (
        <div className="panel invite">
          <span className="muted">Código para invitar</span>
          <strong className="code">{L.invite_code}</strong>
          <button type="button" onClick={() => navigator.clipboard?.writeText(L.invite_code ?? '').then(() => setMsg('Código copiado.'), () => setMsg('Copia el código a mano.'))}>Copiar</button>
          {L.status === 'closed' && <em className="badge">Liga cerrada: nadie más puede entrar</em>}
        </div>
      )}
      {msg && <p role="status">{msg}</p>}
      <div className="panel valuation">
        <div><span className="muted">Participantes</span><strong>{d.members.length}/{L.cfg.max_players}</strong></div>
        <div><span className="muted">Cartas con dueño</span><strong>{d.cards_owned}</strong></div>
        <div><span className="muted">Cartas libres en la liga</span><strong>{d.cards_free}</strong></div>
        <div><span className="muted">Jornadas de temporada</span><strong>{L.cfg.season_matchdays}</strong></div>
      </div>
      <p className="muted">Cada liga tiene su propio fondo de cartas y cada carta tiene un solo dueño dentro de ella. Si alguien vende una carta, vuelve al fondo libre de esta liga.</p>
      <h2>Equipos</h2>
      {d.members.length === 0 ? <p className="muted">Nadie se ha unido todavía.</p> : (
        <ul className="list">{d.members.map((m) => (
          <li key={m.squad_id} className="card-row"><div><strong>{m.squad_name}</strong>{m.is_me && ' (tú)'}
            <div className="muted">{m.player} · {m.cards} jugadores · valor {formatMoney(m.team_value)}</div></div>
            {L.is_owner && !m.is_me && <button type="button" onClick={() => { if (confirm(`¿Expulsar a ${m.squad_name}?`)) void act(() => rpc('league_kick', { p_league: L.id, p_squad: m.squad_id })) }}>Expulsar</button>}
          </li>
        ))}</ul>
      )}
      <div className="toolbar">
        {d.my_squad && <button type="button" onClick={leave}>Salir de la liga</button>}
        {L.is_owner && <>
          <button type="button" onClick={() => void act(() => rpc('league_regenerate_code', { p_league: L.id }), 'Código nuevo generado: el anterior ya no sirve.')}>Cambiar código</button>
          <button type="button" onClick={() => void act(() => rpc('league_set_status', { p_league: L.id, p_status: L.status === 'open' ? 'closed' : 'open' }))}>{L.status === 'open' ? 'Cerrar inscripciones' : 'Reabrir inscripciones'}</button>
          <button type="button" onClick={() => setEditing(!editing)}>{editing ? 'Ocultar ajustes' : 'Ajustes de la liga'}</button>
          <button type="button" onClick={remove}>Borrar liga</button>
        </>}
      </div>
      {L.is_owner && editing && (
        <div className="panel">
          <h2>Ajustes de la liga</h2>
          <p className="muted">Los cambios afectan desde ahora; los equipos ya creados conservan su reparto inicial.</p>
          <SettingsForm initial={L.cfg} label="Guardar ajustes" onSubmit={(s) => void act(() => rpc('league_update_settings', { p_league: L.id, p_settings: s }), 'Ajustes guardados.')} />
        </div>
      )}
    </>
  )
}

type Row = { squad_id: string; squad_name: string; player: string; is_me: boolean; points: number; last_points: number; budget: number; team_value: number }
export function LeagueStandings() {
  const { d, tick } = useOutletContext<Ctx>()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [error, setError] = useState('')
  useEffect(() => { if (d.my_squad) rpc<Row[]>('league_standings', { p_league: d.league.id }).then(setRows).catch((e) => setError(errorMessage(e))) }, [d.league.id, d.my_squad, tick])
  if (!d.my_squad) return <p className="muted">Crea tu equipo para ver la clasificación.</p>
  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <p className="muted">Puntos Fantasy acumulados de tus titulares en las jornadas jugadas. Los empates se ordenan por valor del equipo.</p>
      <table className="table">
        <thead><tr><th>#</th><th>Equipo</th><th>Puntos</th><th>Última</th><th>Valor</th><th>Dinero</th></tr></thead>
        <tbody>{rows?.map((r, i) => (
          <tr key={r.squad_id} className={r.is_me ? 'me' : ''}><td>{i + 1}</td><td>{r.squad_name}<div className="muted">{r.player}</div></td><td>{Math.round(r.points * 10) / 10}</td><td>{Math.round(r.last_points * 10) / 10}</td><td>{formatMoney(r.team_value)}</td><td>{formatMoney(r.budget)}</td></tr>
        ))}</tbody>
      </table>
    </>
  )
}

export function LeagueTeam() {
  const { d, reload, tick } = useOutletContext<Ctx>()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (d.my_squad) return <SquadView id={d.my_squad} tick={tick} />

  async function create(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    try { await rpc('create_squad', { p_league: d.league.id, p_name: name }); reload() }
    catch (err) { setError(errorMessage(err)); setBusy(false) }
  }
  return (
    <form className="panel" onSubmit={create}>
      <h2>Crea tu equipo</h2>
      <p className="muted">Recibirás {d.league.roster_size} cartas al azar y {formatMoney(d.league.initial_budget)} de presupuesto.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <label>Nombre de tu equipo <input value={name} maxLength={30} onChange={(e) => setName(e.target.value)} required /></label>
      <button disabled={busy}>{busy ? 'Repartiendo cartas…' : 'Crear equipo y recibir plantilla'}</button>
    </form>
  )
}
