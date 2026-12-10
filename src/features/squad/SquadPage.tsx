import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { ELEMENTS, POSITIONS, STATS, TECH_TYPES, formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Portrait, RarityTag } from '../catalog/parts'

type Tech = { slot: number; id: string; name: string; type: string; element: string | null; power: number }
type Card = {
  id: string; card_id: number; name: string; nickname: string | null; image_url: string | null; position: string
  element: string; game_code: string; rarity_id: string; rarity_name: string; rarity_color: string; multiplier: number
  value: number; level: number; xp: number; rating: number; lineup_slot: number | null; techniques: Tech[]
  learnable_ids: string[]; stats: Record<string, number>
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

export function SquadPage() {
  const { id = '' } = useParams()
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<string | null>(null)   // carta elegida para colocar o editar
  const [name, setName] = useState('')

  const load = useCallback(() => {
    rpc<Detail>('squad_detail', { p_squad: id }).then(setD).catch((e) => setError(errorMessage(e)))
  }, [id])
  useEffect(load, [load])

  const act = async (fn: string, args: Record<string, unknown>) => {
    setError('')
    try { await rpc(fn, args); load() } catch (e) { setError(errorMessage(e)) }
  }

  const bySlot = useMemo(() => new Map(d?.cards.filter((c) => c.lineup_slot).map((c) => [c.lineup_slot!, c])), [d])
  if (!d) return <section><h1>Mi equipo</h1>{error ? <p className="error" role="alert">{error}</p> : <p>Cargando…</p>}</section>

  const card = d.cards.find((c) => c.id === selected) ?? null
  const bench = d.cards.filter((c) => !c.lineup_slot)
  const rows = ['DEL', 'MED', 'DEF', 'POR'].map((pos) => d.slots.filter((s) => s.position === pos))

  // Coloca la carta elegida en un hueco (si el hueco es de su posición) o la saca del once.
  const place = (slot: number) => {
    if (!card) { const c = bySlot.get(slot); if (c) setSelected(c.id); return }
    const next: (string | null)[] = d.slots.map((s) => bySlot.get(s.slot)?.id ?? null)
    const from = next.indexOf(card.id)
    if (from >= 0) next[from] = null
    next[slot - 1] = card.id
    void act('set_lineup', { p_squad: id, p_cards: next })
    setSelected(null)
  }
  const fits = (slot: number) => !!card && d.slots[slot - 1].position === card.position

  return (
    <section>
      <p><Link to="/equipo">← Mis equipos</Link></p>
      <h1>{d.squad.name}</h1>
      <p className="muted">{d.squad.league_name}</p>
      {error && <p className="error" role="alert">{error}</p>}

      <div className="panel valuation">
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
          <input placeholder="Nuevo nombre" value={name} maxLength={30} onChange={(e) => setName(e.target.value)} />
          <button disabled={name.trim().length < 2}>Renombrar</button>
        </form>
      </div>

      <h2>Alineación</h2>
      <p className="muted">{card ? `Elige un hueco para ${card.name} (los de su posición están resaltados) o pulsa de nuevo para soltar.` : 'Pulsa un jugador para elegirlo y luego un hueco para colocarlo.'}</p>
      <div className="pitch" aria-label="Campo">
        {rows.map((row, i) => (
          <div className="pitch-row" key={i}>
            {row.map((s) => {
              const c = bySlot.get(s.slot)
              return (
                <button key={s.slot} type="button" className={`slot${fits(s.slot) ? ' fits' : ''}${c && c.id === selected ? ' sel' : ''}`}
                  onClick={() => place(s.slot)} title={POSITIONS[s.position]}>
                  {c ? <><Portrait url={c.image_url} name={c.name} element={c.element} /><span>{c.name}</span></> : <span className="muted">{s.position} vacío</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>

      <h2>Banquillo y resto de la plantilla ({bench.length})</h2>
      <ul className="list">
        {bench.map((c) => <CardRow key={c.id} c={c} selected={c.id === selected} onSelect={() => setSelected(c.id === selected ? null : c.id)} />)}
      </ul>

      {card && (
        <TechEditor card={card} stock={d.stock} onTeach={(slot, tech) => act('teach_technique', { p_card: card.id, p_slot: slot, p_technique: tech })}
          onForget={(slot) => act('forget_technique', { p_card: card.id, p_slot: slot })} />
      )}

      <h2>Técnicas en el almacén</h2>
      {d.stock.length === 0 ? <p className="muted">No tienes técnicas sueltas. Se comprarán en el mercado de técnicas (Fase 4).</p> : (
        <ul className="list">{d.stock.map((t) => (
          <li key={t.id} className="card-row"><strong>{t.name}</strong> <span className="muted">{TECH_TYPES[t.type]} · potencia {t.power} · ×{t.quantity}</span></li>
        ))}</ul>
      )}
    </section>
  )
}

function CardRow({ c, selected, onSelect }: { c: Card; selected: boolean; onSelect: () => void }) {
  return (
    <li className={`card-row${selected ? ' sel' : ''}`}>
      <button type="button" className="link" onClick={onSelect}><Portrait url={c.image_url} name={c.name} element={c.element} /></button>
      <div>
        <strong>{c.name}</strong> <RarityTag rarity={{ name: c.rarity_name, color: c.rarity_color }} />
        <div className="muted">{POSITIONS[c.position]} · {ELEMENTS[c.element]} · {c.game_code} · nivel {c.level} · valoración {c.rating} · {formatMoney(c.value)}</div>
        <div className="muted">{c.techniques.map((t) => t.name).join(', ') || 'Sin técnicas'}</div>
      </div>
      <button type="button" onClick={onSelect}>{selected ? 'Soltar' : 'Elegir'}</button>
    </li>
  )
}

function TechEditor({ card, stock, onTeach, onForget }: {
  card: Card; stock: Stock[]; onTeach: (slot: number, tech: string) => void; onForget: (slot: number) => void
}) {
  const [slot, setSlot] = useState(1)
  const usable = stock.filter((t) => card.learnable_ids.includes(t.id) && !card.techniques.some((x) => x.id === t.id))
  return (
    <div className="panel">
      <h2>{card.name}</h2>
      <p className="muted">Ficha: {STATS.map(([k, l]) => `${l} ${Math.round(card.stats[k] * card.multiplier)}`).join(' · ')}</p>
      <p className="muted">Partidos {card.stats_played.matches} · goles {card.stats_played.goals} · asistencias {card.stats_played.assists} · paradas {card.stats_played.saves} · puntos {card.stats_played.fantasy_points}</p>
      <h3>Técnicas (4 huecos)</h3>
      <ol className="slots-tech">
        {[1, 2, 3, 4].map((n) => {
          const t = card.techniques.find((x) => x.slot === n)
          return <li key={n}>{t ? <>{t.name} <span className="muted">{TECH_TYPES[t.type]} · {t.power}</span> <button type="button" onClick={() => onForget(n)}>Olvidar</button></> : <span className="muted">Hueco libre</span>}</li>
        })}
      </ol>
      <h3>Enseñar una técnica del almacén</h3>
      {usable.length === 0 ? <p className="muted">No tienes ninguna técnica compatible con esta carta.</p> : (
        <div className="toolbar">
          <label>En el hueco <select value={slot} onChange={(e) => setSlot(Number(e.target.value))}>{[1, 2, 3, 4].map((n) => <option key={n}>{n}</option>)}</select></label>
          {usable.map((t) => <button key={t.id} type="button" onClick={() => onTeach(slot, t.id)}>Enseñar {t.name} (×{t.quantity})</button>)}
        </div>
      )}
      <p className="muted">Si el hueco está ocupado, la técnica anterior se pierde. Enseñar gasta una copia.</p>
    </div>
  )
}
