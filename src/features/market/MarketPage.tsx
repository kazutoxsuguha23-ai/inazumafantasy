import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ELEMENTS, POSITIONS, TECH_TYPES, formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../../lib/supabase'
import { Portrait, RarityTag } from '../catalog/parts'
import type { LeagueDetail } from '../squad/LeaguePage'

type Offer = {
  listing_id: string; price: number; card_id: number; name: string; image_url: string | null; position: string; element: string
  game_code: string; team_main: string | null; rarity_id: string; rarity_name: string; rarity_color: string; value: number; rating: number
}
type TechOffer = { listing_id: string; price: number; id: string; name: string; type: string; element: string | null; power: number; owned: number }
type State = {
  enabled: boolean; next_refresh_at: string; squad_id: string; budget: number; sell_percent: number
  roster: { count: number; min: number; max: number }; cards: Offer[]; techniques: TechOffer[]; cfg: Record<string, number | boolean>
}

function useCountdown(iso: string | undefined, onZero: () => void) {
  const [left, setLeft] = useState(0)
  useEffect(() => {
    if (!iso) return
    const calc = () => Math.max(0, Math.round((new Date(iso).getTime() - Date.now()) / 1000))
    setLeft(calc())
    const t = setInterval(() => { const v = calc(); setLeft(v); if (v === 0) { clearInterval(t); onZero() } }, 1000)   // solo es la cuenta atrás visible
    return () => clearInterval(t)
  }, [iso, onZero])
  const h = Math.floor(left / 3600), m = Math.floor((left % 3600) / 60), s = left % 60
  return `${h} h ${String(m).padStart(2, '0')} min ${String(s).padStart(2, '0')} s`
}

export function MarketPage() {
  const { d } = useOutletContext<{ d: LeagueDetail; reload: () => void }>()
  const league = d.league.id
  const { profile } = useAuth()
  const [s, setS] = useState<State | null>(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [live, setLive] = useState(false)

  const load = useCallback(() => { rpc<State>('market_state', { p_league: league }).then(setS).catch((e) => setError(errorMessage(e))) }, [league])
  useEffect(load, [load])

  // Realtime: cualquier cambio en las ofertas de esta liga refresca el mercado sin recargar la página.
  useEffect(() => {
    const ch = supabase.channel(`mercado-${league}`)
    for (const table of ['market_listings', 'technique_listings'])
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `league_id=eq.${league}` }, () => load())
    ch.subscribe((status) => setLive(status === 'SUBSCRIBED'))
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [league, load])
  // Solo si Realtime no está conectado, se consulta de vez en cuando como red de seguridad.
  useEffect(() => { if (live) return; const t = setInterval(load, 20000); return () => clearInterval(t) }, [live, load])

  const countdown = useCountdown(s?.next_refresh_at, load)

  async function buy(fn: 'buy_card' | 'buy_technique', id: string, label: string) {
    setError(''); setNotice('')
    try { await rpc(fn, { p_listing: id }); setNotice(`Has fichado: ${label}.`) } catch (e) { setError(errorMessage(e)) }
    load()
  }

  if (!s) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Tu caja</span><strong>{formatMoney(s.budget)}</strong></div>
        <div><span className="muted">Plantilla</span><strong>{s.roster.count} / {s.roster.max}</strong></div>
        <div><span className="muted">Próxima renovación</span><strong>{s.enabled ? countdown : 'Mercado cerrado'}</strong></div>
        <div><span className="muted">Sincronización</span><strong>{live ? 'En directo' : 'Reconectando…'}</strong></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      <h2>Jugadores en venta</h2>
      {s.cards.length === 0 && <p className="muted">No queda ningún jugador en el mercado. Espera a la próxima renovación.</p>}
      <ul className="market-grid">
        {s.cards.map((o) => (
          <li key={o.listing_id} className="market-card" style={{ borderColor: o.rarity_color }}>
            <Portrait url={o.image_url} name={o.name} element={o.element} />
            <strong>{o.name}</strong>
            <RarityTag rarity={{ name: o.rarity_name, color: o.rarity_color }} />
            <span className="muted">{POSITIONS[o.position]} · {ELEMENTS[o.element]} · {o.game_code}{o.team_main ? ` · ${o.team_main}` : ''}</span>
            <span className="muted">Valoración {o.rating}</span>
            <button type="button" disabled={!s.enabled || o.price > s.budget} onClick={() => buy('buy_card', o.listing_id, o.name)}>Fichar · {formatMoney(o.price)}</button>
          </li>
        ))}
      </ul>

      <h2>Técnicas en venta</h2>
      {s.techniques.length === 0 && <p className="muted">No hay técnicas a la venta ahora mismo.</p>}
      <ul className="list">
        {s.techniques.map((t) => (
          <li key={t.listing_id} className="card-row">
            <div><strong>{t.name}</strong> <span className="muted">{TECH_TYPES[t.type]}{t.element ? ` · ${ELEMENTS[t.element]}` : ''} · potencia {t.power}{t.owned ? ` · tienes ${t.owned}` : ''}</span></div>
            <button type="button" disabled={!s.enabled || t.price > s.budget} onClick={() => buy('buy_technique', t.listing_id, t.name)}>Comprar · {formatMoney(t.price)}</button>
          </li>
        ))}
      </ul>
      <p className="muted">Cada oferta es única: el primero que la compre se la lleva. Puedes vender jugadores desde su ficha en «Mi equipo» y recuperas el {s.sell_percent} % de su valor.</p>

      {profile?.role === 'admin' && <AdminBox league={league} s={s} onDone={load} />}
    </>
  )
}

const FIELDS: [string, string][] = [
  ['market_size', 'Jugadores en el mercado'], ['tech_market_size', 'Técnicas en el mercado'], ['market_cycle_hours', 'Horas por ciclo'],
  ['market_markup_percent', '% del valor como precio'], ['sell_percent', '% recuperado al vender'], ['income_percent', '% de ingreso diario'],
  ['income_hour_utc', 'Hora del ingreso (UTC)'], ['max_cash', 'Límite de caja (0 = sin límite)'],
]

function AdminBox({ league, s, onDone }: { league: string; s: State; onDone: () => void }) {
  const [vals, setVals] = useState<Record<string, string>>({})
  const [enabled, setEnabled] = useState(Boolean(s.cfg.market_enabled))
  const [msg, setMsg] = useState('')
  async function save(e: FormEvent) {
    e.preventDefault(); setMsg('')
    const p: Record<string, unknown> = { market_enabled: enabled }
    for (const [k] of FIELDS) if (vals[k] !== undefined && vals[k] !== '') p[k] = Number(vals[k])
    try { await rpc('admin_update_league_settings', { p_league: league, p_settings: p }); setMsg('Ajustes guardados.'); onDone() } catch (err) { setMsg(errorMessage(err)) }
  }
  async function refresh() { try { await rpc('admin_market_refresh', { p_league: league }); setMsg('Mercado renovado.'); onDone() } catch (err) { setMsg(errorMessage(err)) } }
  return (
    <form className="panel" onSubmit={save}>
      <h2>Ajustes de economía (administrador)</h2>
      <label><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Mercado abierto</label>
      <div className="stat-grid">
        {FIELDS.map(([k, l]) => (
          <label key={k}>{l}<input type="number" step="any" placeholder={String(s.cfg[k])} value={vals[k] ?? ''} onChange={(e) => setVals({ ...vals, [k]: e.target.value })} /></label>
        ))}
      </div>
      <div className="toolbar"><button>Guardar ajustes</button><button type="button" onClick={refresh}>Renovar mercado ahora</button></div>
      {msg && <p role="status">{msg}</p>}
    </form>
  )
}
