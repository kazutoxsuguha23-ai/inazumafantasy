import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ELEMENTS, POSITIONS, formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'
import { Portrait, RarityTag } from '../catalog/parts'
import type { LeagueDetail } from '../squad/LeaguePage'
import { clock, useMarket, useNow, type MarketState } from './useMarket'

export function MarketPage() {
  const { d } = useOutletContext<{ d: LeagueDetail; reload: () => void }>()
  const league = d.league.id
  const { profile } = useAuth()
  const { s, error, setError, live, load } = useMarket(league)
  const [notice, setNotice] = useState('')
  const [bids, setBids] = useState<Record<string, string>>({})
  const now = useNow()
  const asked = useRef(new Set<string>())

  // Cuando una puja llega a cero se pide el estado: el servidor la cierra y reparte la carta.
  useEffect(() => {
    if (!s) return
    const due = s.cards.filter((o) => o.auction && new Date(o.auction.ends_at).getTime() <= now && !asked.current.has(o.listing_id))
    if (due.length) { due.forEach((o) => asked.current.add(o.listing_id)); setTimeout(load, 1500) }
    if (new Date(s.next_refresh_at).getTime() <= now && !asked.current.has('refresh:' + s.next_refresh_at)) { asked.current.add('refresh:' + s.next_refresh_at); setTimeout(load, 1500) }
  }, [now, s, load])

  async function act(label: string, fn: string, args: Record<string, unknown>) {
    setError(''); setNotice('')
    try {
      const r = await rpc<{ ended?: boolean }>(fn, args)
      setNotice(r?.ended ? 'Esa puja ya había terminado; mira el resultado en tu equipo y en Economía.' : label)
    } catch (e) { setError(errorMessage(e)) }
    load()
  }

  if (!s) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Tu caja</span><strong>{formatMoney(s.budget)}</strong></div>
        <div><span className="muted">Plantilla</span><strong>{s.roster.count} / {s.roster.max}</strong></div>
        <div><span className="muted">Próxima renovación</span><strong>{s.enabled ? clock(new Date(s.next_refresh_at).getTime() - now) : 'Mercado cerrado'}</strong></div>
        <div><span className="muted">Sincronización</span><strong>{live ? 'En directo' : 'Reconectando…'}</strong></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}

      <h2>Jugadores en venta</h2>
      <p className="muted">Puedes pagar el precio completo («Fichar ya») o abrir una puja de {String(s.cfg.auction_minutes)} minutos: puja cualquier participante y gana quien más ofrezca al terminar. El dinero de tu puja queda retenido y se te devuelve si te superan.</p>
      {s.cards.length === 0 && <p className="muted">No queda ningún jugador en el mercado. Espera a la próxima renovación.</p>}
      <ul className="market-grid">
        {s.cards.map((o) => {
          const a = o.auction
          const left = a ? new Date(a.ends_at).getTime() - now : 0
          const amount = bids[o.listing_id] ?? String(o.min_bid)
          const submit = (e: FormEvent) => { e.preventDefault(); void act(a ? 'Puja enviada.' : 'Puja abierta.', 'place_bid', { p_listing: o.listing_id, p_amount: Number(amount) }) }
          return (
            <li key={o.listing_id} className="market-card" style={{ borderColor: o.rarity_color }}>
              <Portrait url={o.image_url} name={o.name} element={o.element} />
              <strong>{o.name}</strong>
              <RarityTag rarity={{ name: o.rarity_name, color: o.rarity_color }} />
              <span className="muted">{POSITIONS[o.position]} · {ELEMENTS[o.element]} · {o.game_code}{o.team_main ? ` · ${o.team_main}` : ''}</span>
              <span className="muted">Valoración {o.rating}</span>
              {a && (
                <div className="auction" role="group" aria-label={`Puja por ${o.name}`}>
                  <strong>Puja: {formatMoney(a.top_bid)}</strong>
                  <span className="muted">{a.top_is_me ? 'Vas ganando tú' : `Lidera ${a.top_name ?? 'alguien'}`} · {left > 0 ? clock(left) : 'cerrando…'}</span>
                </div>
              )}
              {!(a && a.top_is_me) && (
                <form className="bid-form" onSubmit={submit}>
                  <input type="number" min={o.min_bid} step={10000} value={amount} aria-label={`Importe de la puja por ${o.name}`}
                    onChange={(e) => setBids({ ...bids, [o.listing_id]: e.target.value })} />
                  <button disabled={!s.enabled || Number(amount) > s.budget}>{a ? 'Pujar' : 'Abrir puja'}</button>
                </form>
              )}
              <button type="button" disabled={!s.enabled || o.price > s.budget + (a?.top_is_me ? a.top_bid : 0)}
                onClick={() => act(`Has fichado: ${o.name}.`, 'buy_card', { p_listing: o.listing_id })}>Fichar ya · {formatMoney(o.price)}</button>
            </li>
          )
        })}
      </ul>
      <p className="muted">Puja mínima para abrir: {String(s.cfg.auction_min_percent)} % del precio. Cada puja siguiente debe superar la anterior en al menos {formatMoney(Number(s.cfg.auction_min_raise))}. Puedes vender jugadores desde su ficha en «Mi equipo» y recuperas el {s.sell_percent} % de su valor.</p>

      {profile?.role === 'admin' && <AdminBox league={league} s={s} onDone={load} />}
    </>
  )
}

const FIELDS: [string, string][] = [
  ['market_size', 'Jugadores en el mercado'], ['tech_market_size', 'Técnicas en el mercado'], ['market_cycle_hours', 'Horas por ciclo'],
  ['auction_minutes', 'Minutos de cada puja'], ['auction_min_percent', '% mínimo para abrir puja'], ['auction_min_raise', 'Subida mínima entre pujas'],
  ['market_markup_percent', '% del valor como precio'], ['sell_percent', '% recuperado al vender'], ['income_percent', '% de ingreso diario'],
  ['income_hour_utc', 'Hora del ingreso (UTC)'], ['max_cash', 'Límite de caja (0 = sin límite)'], ['out_of_position_penalty', 'Puntos menos fuera de posición'],
]

function AdminBox({ league, s, onDone }: { league: string; s: MarketState; onDone: () => void }) {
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
