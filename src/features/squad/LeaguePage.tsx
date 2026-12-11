import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { SquadView } from './SquadPage'
import { useMarket, useNow, type MarketCtx } from '../market/useMarket'

export type LeagueDetail = {
  league: { id: string; name: string; status: string; initial_budget: number; roster_size: number }
  my_squad: string | null
  members: { squad_name: string; player: string; is_me: boolean; cards: number; team_value: number }[]
  cards_owned: number; cards_free: number
}
export type Ctx = { d: LeagueDetail; reload: () => void; market: MarketCtx; now: number }

/** Marco de una liga: su propia zona con pestañas. */
export function LeagueLayout() {
  const { id = '' } = useParams()
  const [d, setD] = useState<LeagueDetail | null>(null)
  const [error, setError] = useState('')
  const reload = useCallback(() => { rpc<LeagueDetail>('league_detail', { p_league: id }).then(setD).catch((e) => setError(errorMessage(e))) }, [id])
  useEffect(reload, [reload])

  const market = useMarket(id, Boolean(d?.my_squad))
  const now = useNow()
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
        <span className="tab-off" title="Fase 5">Clasificación</span>
        <span className="tab-off" title="Fase 6">Intercambios</span>
        <span className="tab-off" title="Fase 7">Partidos</span>
      </nav>
      <Outlet context={{ d, reload, market, now } satisfies Ctx} />
    </section>
  )
}

export function LeagueSummary() {
  const { d } = useOutletContext<Ctx>()
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Participantes</span><strong>{d.members.length}</strong></div>
        <div><span className="muted">Cartas con dueño</span><strong>{d.cards_owned}</strong></div>
        <div><span className="muted">Cartas libres en la liga</span><strong>{d.cards_free}</strong></div>
        <div><span className="muted">Presupuesto inicial</span><strong>{formatMoney(d.league.initial_budget)}</strong></div>
      </div>
      <p className="muted">Cada liga tiene su propio fondo de cartas y cada carta tiene un solo dueño dentro de ella. Si alguien vende una carta, vuelve al fondo libre de esta liga.</p>
      <h2>Equipos</h2>
      {d.members.length === 0 ? <p className="muted">Nadie se ha unido todavía.</p> : (
        <ul className="list">{d.members.map((m, i) => (
          <li key={i} className="card-row"><div><strong>{m.squad_name}</strong>{m.is_me && ' (tú)'}
            <div className="muted">{m.player} · {m.cards} jugadores · valor {formatMoney(m.team_value)}</div></div></li>
        ))}</ul>
      )}
    </>
  )
}

export function LeagueTeam() {
  const { d, reload } = useOutletContext<Ctx>()
  const [name, setName] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (d.my_squad) return <SquadView id={d.my_squad} />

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
