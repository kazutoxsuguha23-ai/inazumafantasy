import { useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'
import type { Ctx } from '../squad/LeaguePage'
import { OfferCard } from './OfferCard'
import { clock, type MarketState } from './useMarket'

export function MarketPage() {
  const { d, market, now } = useOutletContext<Ctx>()
  const league = d.league.id
  const { profile } = useAuth()
  const { s, error, setError, live, load } = market
  const [notice, setNotice] = useState('')

  async function act(label: string, fn: string, args: Record<string, unknown>) {
    setError(''); setNotice('')
    try {
      const r = await rpc<{ ended?: boolean }>(fn, args)
      setNotice(r?.ended ? 'Esa puja ya había terminado; mira el resultado en tu equipo y en Economía.' : label)
    } catch (e) { setError(errorMessage(e)) }
    load()
  }

  if (!s) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>
  const forSale = s.cards.filter((o) => !o.auction)
  const inAuction = s.cards.length - forSale.length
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
      <p className="muted">Paga el precio completo («Fichar ya») o abre una puja de {String(s.cfg.auction_minutes)} minutos: el jugador pasará a la pestaña <strong>Pujas</strong>, donde puede pujar cualquier participante, y gana quien más ofrezca al terminar. El dinero de tu puja queda retenido y se te devuelve si te superan.{inAuction > 0 ? ` Ahora hay ${inAuction} en puja.` : ''}</p>
      {forSale.length === 0 && <p className="muted">No queda ningún jugador a la venta. Mira la pestaña Pujas o espera a la próxima renovación.</p>}
      <ul className="market-grid">
        {forSale.map((o) => <OfferCard key={o.listing_id} o={o} s={s} now={now} act={act} />)}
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
