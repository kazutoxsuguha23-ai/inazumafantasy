import { useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import type { Ctx } from '../squad/LeaguePage'
import { OfferCard } from './OfferCard'

/** Todas las pujas abiertas del mercado actual de esta liga. */
export function PujasPage() {
  const { market, now } = useOutletContext<Ctx>()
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
  const auctions = s.cards.filter((o) => o.auction).sort((x, y) => new Date(x.auction!.ends_at).getTime() - new Date(y.auction!.ends_at).getTime())
  const mine = auctions.filter((o) => o.auction!.top_is_me)
  return (
    <>
      <div className="panel valuation">
        <div><span className="muted">Tu caja</span><strong>{formatMoney(s.budget)}</strong></div>
        <div><span className="muted">Pujas abiertas</span><strong>{auctions.length}</strong></div>
        <div><span className="muted">Vas ganando</span><strong>{mine.length}</strong></div>
        <div><span className="muted">Sincronización</span><strong>{live ? 'En directo' : 'Reconectando…'}</strong></div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {notice && <p className="ok" role="status">{notice}</p>}
      <h2>Pujas abiertas</h2>
      <p className="muted">Ordenadas por cuánto les queda. Gana quien más haya ofrecido cuando termine el tiempo; el dinero que pujas queda retenido y se devuelve si te superan.</p>
      {auctions.length === 0 && <p className="muted">No hay ninguna puja abierta. Abre una desde la pestaña Mercado.</p>}
      <ul className="market-grid">
        {auctions.map((o) => <OfferCard key={o.listing_id} o={o} s={s} now={now} act={act} />)}
      </ul>
    </>
  )
}
