import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router-dom'
import { CardInfoPopup } from './CardInfoPopup'
import { ELEMENTS, POSITIONS, formatMoney } from '../../lib/catalog'
import { Portrait, RarityTag } from '../catalog/parts'
import { clock, type MarketState, type Offer } from './useMarket'

/** Tarjeta de un jugador en venta o en puja. */
export function OfferCard({ o, s, now, act }: {
  o: Offer; s: MarketState; now: number; act: (label: string, fn: string, args: Record<string, unknown>) => Promise<void>
}) {
  const a = o.auction
  const { id: league } = useParams()
  const [info, setInfo] = useState(false)
  const [amount, setAmount] = useState<string | null>(null)
  const value = amount ?? String(o.min_bid)
  const left = a ? new Date(a.ends_at).getTime() - now : 0
  const submit = (e: FormEvent) => { e.preventDefault(); void act(a ? 'Puja enviada.' : 'Puja abierta: ahora está en la pestaña Pujas.', 'place_bid', { p_listing: o.listing_id, p_amount: Number(value) }) }
  return (
    <li className="market-card" style={{ borderColor: o.rarity_color }}>
      <button type="button" className="portrait-btn" onClick={() => setInfo(true)} aria-label={`Ver estadísticas y técnicas de ${o.name}`} title="Ver estadísticas y técnicas">
        <Portrait url={o.image_url} name={o.name} element={o.element} />
      </button>
      {info && league && <CardInfoPopup league={league} cardId={o.card_id} rating={o.rating} onClose={() => setInfo(false)} />}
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
          <input type="number" min={o.min_bid} step={10000} value={value} aria-label={`Importe de la puja por ${o.name}`} onChange={(e) => setAmount(e.target.value)} />
          <button disabled={!s.enabled || Number(value) > s.budget}>{a ? 'Pujar' : 'Abrir puja'}</button>
        </form>
      )}
      <button type="button" disabled={!s.enabled || o.price > s.budget + (a?.top_is_me ? a.top_bid : 0)}
        onClick={() => act(`Has fichado: ${o.name}.`, 'buy_card', { p_listing: o.listing_id })}>Fichar ya · {formatMoney(o.price)}</button>
    </li>
  )
}
