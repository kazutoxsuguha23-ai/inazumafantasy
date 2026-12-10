import { useCallback, useEffect, useMemo, useState } from 'react'
import { ELEMENTS, POSITIONS, STATS, TECH_TYPES, formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Portrait, RarityTag } from '../catalog/parts'

type Tech = { slot: number; id: string; name: string; type: string; element: string | null; power: number }
type Card = {
  id: string; card_id: number; name: string; nickname: string | null; image_url: string | null; position: string
  element: string; game_code: string; team_main: string | null; rarity_id: string; rarity_name: string; rarity_color: string
  multiplier: number; value: number; level: number; xp: number; rating: number; lineup_slot: number | null
  techniques: Tech[]; learnable_ids: string[]; stats: Record<string, number>
  stats_played: { matches: number; goals: number; assists: number; saves: number; fantasy_points: number }
}
type Stock = { id: string; name: string; type: string; element: string | null; power: number; quantity: number }
type Detail = {
  squad: { id: string; name: string; league_name: string; budget: number; formation: string }
  formations: { code: string }[]
  slots: { slot: number; position: string }[]
  cards: Card[]; stock: Stock[]
  valuation: { cards_value: number; budget: number; total: number }
}

export function SquadView({ id }: { id: string }) {
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const [name, setName] = useState('')

  const load = useCallback(() => { rpc<Detail>('squad_detail', { p_squad: id }).then(setD).catch((e) => setError(errorMessage(e))) }, [id])
  useEffect(load, [load])
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const act = async (fn: string, args: Record<string, unknown>) => {
    setError('')
    try { await rpc(fn, args); load() } catch (e) { setError(errorMessage(e)) }
  }
  const bySlot = useMemo(() => new Map(d?.cards.filter((c) => c.lineup_slot).map((c) => [c.lineup_slot!, c])), [d])
  if (!d) return error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>

  const card = d.cards.find((c) => c.id === open) ?? null
  const bench = d.cards.filter((c) => !c.lineup_slot)
  const rows = ['DEL', 'MED', 'DEF', 'POR'].map((pos) => d.slots.filter((s) => s.position === pos))
  const lineup = () => d.slots.map((s) => bySlot.get(s.slot)?.id ?? null)
  const setLineup = (next: (string | null)[]) => act('set_lineup', { p_squad: id, p_cards: next })

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="panel valuation">
        <div><span className="muted">Equipo</span><strong>{d.squad.name}</strong></div>
        <div><span className="muted">Valor de la plantilla</span><strong>{formatMoney(d.valuation.cards_value)}</strong></div>
        <div><span className="muted">Caja</span><strong>{formatMoney(d.valuation.budget)}</strong></div>
        <div><span className="muted">Patrimonio</span><strong>{formatMoney(d.valuation.total)}</strong></div>
      </div>

      <div className="toolbar">
        <label>Formación
          <select value={d.squad.formation} onChange={(e) => act('set_formation', { p_squad: id, p_formation: e.target.value })}>
            {d.formations.map((f) => <option key={f.code}>{f.code}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => act('auto_lineup', { p_squad: id })}>Mejor once automático</button>
        <form onSubmit={(e) => { e.preventDefault(); void act('rename_squad', { p_squad: id, p_name: name }); setName('') }}>
          <input placeholder="Nuevo nombre del equipo" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <button disabled={name.trim().length < 2}>Renombrar</button>
        </form>
      </div>

      <div className="pitch" aria-label="Campo">
        <svg className="pitch-lines" viewBox="0 0 68 100" preserveAspectRatio="none" aria-hidden="true">
          <rect x="1" y="1" width="66" height="98" /><line x1="1" y1="50" x2="67" y2="50" /><circle cx="34" cy="50" r="9" />
          <rect x="14" y="1" width="40" height="16" /><rect x="24" y="1" width="20" height="6" />
          <rect x="14" y="83" width="40" height="16" /><rect x="24" y="93" width="20" height="6" />
        </svg>
        {rows.map((row, i) => (
          <div className="pitch-row" key={i}>
            {row.map((s) => {
              const c = bySlot.get(s.slot)
              return c ? (
                <button key={s.slot} type="button" className="token" onClick={() => setOpen(c.id)} aria-label={`${c.name}, ${POSITIONS[c.position]}`}>
                  <span className="token-face" style={{ borderColor: c.rarity_color }}><Portrait url={c.image_url} name={c.name} element={c.element} /></span>
                  <span className="token-pos">{c.position}</span>
                  <span className="token-name">{c.name}</span>
                </button>
              ) : (
                <div key={s.slot} className="token empty"><span className="token-face" /><span className="token-pos">{s.position}</span><span className="token-name">vacío</span></div>
              )
            })}
          </div>
        ))}
      </div>

      <h2>Banquillo ({bench.length})</h2>
      <div className="bench">
        {bench.map((c) => (
          <button key={c.id} type="button" className="token" onClick={() => setOpen(c.id)} aria-label={`${c.name}, ${POSITIONS[c.position]}, banquillo`}>
            <span className="token-face" style={{ borderColor: c.rarity_color }}><Portrait url={c.image_url} name={c.name} element={c.element} /></span>
            <span className="token-pos">{c.position}</span>
            <span className="token-name">{c.name}</span>
          </button>
        ))}
        {bench.length === 0 && <p className="muted">Todos tus jugadores están en el once.</p>}
      </div>

      <h2>Técnicas en el almacén</h2>
      {d.stock.length === 0 ? <p className="muted">No tienes técnicas sueltas. Se comprarán en el mercado de técnicas (Fase 4).</p> : (
        <ul className="list">{d.stock.map((t) => (
          <li key={t.id} className="card-row"><strong>{t.name}</strong> <span className="muted">{TECH_TYPES[t.type]} · potencia {t.power} · ×{t.quantity}</span></li>
        ))}</ul>
      )}

      {card && (
        <div className="modal-back" onClick={() => setOpen(null)}>
          <div className="modal" role="dialog" aria-modal="true" aria-label={card.name} onClick={(e) => e.stopPropagation()}>
            <button type="button" className="modal-close" onClick={() => setOpen(null)} aria-label="Cerrar">×</button>
            <CardSummary card={card} stock={d.stock} d={d} lineup={lineup()}
              onLineup={(n) => { setOpen(null); void setLineup(n) }}
              onSell={async () => { if (!window.confirm(`¿Vender a ${card.name}? Se pierden sus técnicas y vuelve al mercado de la liga.`)) return; setOpen(null); await act('sell_card', { p_card: card.id }) }}
              onTeach={(slot, tech) => act('teach_technique', { p_card: card.id, p_slot: slot, p_technique: tech })}
              onForget={(slot) => act('forget_technique', { p_card: card.id, p_slot: slot })} />
          </div>
        </div>
      )}
    </>
  )
}

function CardSummary({ card, stock, d, lineup, onLineup, onSell, onTeach, onForget }: {
  card: Card; stock: Stock[]; d: Detail; lineup: (string | null)[]; onSell: () => void
  onLineup: (next: (string | null)[]) => void; onTeach: (slot: number, tech: string) => void; onForget: (slot: number) => void
}) {
  const [slot, setSlot] = useState(1)
  const usable = stock.filter((t) => card.learnable_ids.includes(t.id) && !card.techniques.some((x) => x.id === t.id))
  const slotsOfPos = d.slots.filter((s) => s.position === card.position).map((s) => s.slot)
  const byId = new Map(d.cards.map((c) => [c.id, c]))

  // Poner a esta carta en un hueco de su posición (sustituye a quien estuviera ahí) o sacarla del once.
  const placeAt = (n: number) => { const next = [...lineup]; const from = next.indexOf(card.id); if (from >= 0) next[from] = null; next[n - 1] = card.id; onLineup(next) }
  const remove = () => onLineup(lineup.map((x) => (x === card.id ? null : x)))

  return (
    <div>
      <div className="summary-head">
        <Portrait url={card.image_url} name={card.name} element={card.element} />
        <div>
          <h2>{card.name}</h2>
          <div className="muted">{POSITIONS[card.position]} · {ELEMENTS[card.element]} · {card.game_code}{card.team_main ? ` · ${card.team_main}` : ''}</div>
          <RarityTag rarity={{ name: card.rarity_name, color: card.rarity_color }} /> <span className="muted">nivel {card.level} · valoración {card.rating} · {formatMoney(card.value)}</span>
        </div>
      </div>
      <div className="stat-grid">
        {STATS.map(([k, l]) => <div key={k}><span className="muted">{l}</span><strong>{Math.round(card.stats[k] * card.multiplier)}</strong></div>)}
      </div>
      <p className="muted">Partidos {card.stats_played.matches} · goles {card.stats_played.goals} · asistencias {card.stats_played.assists} · paradas {card.stats_played.saves} · puntos {card.stats_played.fantasy_points}</p>

      <h3>Alineación</h3>
      {card.lineup_slot ? (
        <div className="toolbar">
          <span>Titular ({card.position}).</span>
          <button type="button" onClick={remove}>Mandar al banquillo</button>
        </div>
      ) : <p className="muted">En el banquillo. Elige a quién sustituye:</p>}
      <div className="toolbar">
        {slotsOfPos.filter((n) => n !== card.lineup_slot).map((n) => {
          const who = lineup[n - 1] ? byId.get(lineup[n - 1]!) : null
          return <button key={n} type="button" onClick={() => placeAt(n)}>{who ? `Cambiar por ${who.name}` : `Ocupar hueco libre (${card.position})`}</button>
        })}
        {slotsOfPos.length === 0 && <span className="muted">La formación actual no tiene huecos de esta posición.</span>}
      </div>

      <h3>Técnicas (4 huecos)</h3>
      <ol className="slots-tech">
        {[1, 2, 3, 4].map((n) => {
          const t = card.techniques.find((x) => x.slot === n)
          return <li key={n}>{t ? <>{t.name} <span className="muted">{TECH_TYPES[t.type]} · {t.power}</span> <button type="button" onClick={() => onForget(n)}>Olvidar</button></> : <span className="muted">Hueco libre</span>}</li>
        })}
      </ol>
      {usable.length === 0 ? <p className="muted">No tienes técnicas del almacén compatibles con esta carta.</p> : (
        <div className="toolbar">
          <label>Enseñar en el hueco <select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
          {usable.map((t) => <button key={t.id} type="button" onClick={() => onTeach(slot, t.id)}>{t.name} (×{t.quantity})</button>)}
        </div>
      )}
      <p className="muted">Si el hueco está ocupado, la técnica anterior se pierde. Enseñar gasta una copia.</p>
      <h3>Venta</h3>
      <button type="button" className="danger" onClick={onSell}>Vender al sistema</button>
    </div>
  )
}
