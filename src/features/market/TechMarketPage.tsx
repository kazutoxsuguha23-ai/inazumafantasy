import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { ELEMENTS, TECH_TYPES, formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import type { LeagueDetail } from '../squad/LeaguePage'
import { clock, useMarket, useNow } from './useMarket'

/** Mercado de técnicas: pestaña aparte. Cada oferta es única; el primero que la compra se la lleva. */
export function TechMarketPage() {
  const { d } = useOutletContext<{ d: LeagueDetail; reload: () => void }>()
  const { s, error, setError, live, load } = useMarket(d.league.id)
  const [notice, setNotice] = useState('')
  const now = useNow()

  async function buy(id: string, name: string) {
    setError(''); setNotice('')
    try { await rpc('buy_technique', { p_listing: id }); setNotice(`Has comprado: ${name}.`) } catch (e) { setError(errorMessage(e)) }
    load()
  }
  if (!s) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Tu caja</span><strong>{formatMoney(s.budget)}</strong></div>
        <div><span className="muted">Próxima renovación</span><strong>{s.enabled ? clock(new Date(s.next_refresh_at).getTime() - now) : 'Mercado cerrado'}</strong></div>
        <div><span className="muted">Sincronización</span><strong>{live ? 'En directo' : 'Reconectando…'}</strong></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}
      <h2>Técnicas en venta</h2>
      {s.techniques.length === 0 && <p className="muted">No hay técnicas a la venta ahora mismo.</p>}
      <ul className="list">
        {s.techniques.map((t) => (
          <li key={t.listing_id} className="card-row">
            <div><strong>{t.name}</strong> <span className="muted">{TECH_TYPES[t.type]}{t.element ? ` · ${ELEMENTS[t.element]}` : ''} · potencia {t.power}{t.owned ? ` · tienes ${t.owned}` : ''}</span></div>
            <button type="button" disabled={!s.enabled || t.price > s.budget} onClick={() => buy(t.listing_id, t.name)}>Comprar · {formatMoney(t.price)}</button>
          </li>
        ))}
      </ul>
      <p className="muted">Cada oferta es única: el primero que la compre se la lleva. La misma técnica puede volver a salir en otra renovación y las copias se acumulan en tu almacén. Se enseñan desde la ficha de cada jugador, en «Mi equipo».</p>
    </>
  )
}
