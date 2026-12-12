import { useEffect, useState } from 'react'
import { ELEMENTS, POSITIONS, STATS, TECH_TYPES, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import { ElementChip, Portrait, RarityTag } from '../catalog/parts'

type Detail = {
  card: Record<string, any>; rarity: { name: string; color: string; stat_multiplier: number } | null; stats: Record<string, number> | null
  techniques: { id: string; name: string; type: string; element: string | null; power: number; estimated: boolean; learn_level: number | null; learn_story: boolean }[]
}
type Info = { saved: boolean; level?: number; xp?: number; matches_played?: number; goals?: number; assists?: number; saves?: number; fantasy_points?: number; techniques?: { id: string; name: string; type: string; power: number }[] }

/** Ficha de una carta dentro de una liga: media, estadísticas y técnicas. */
export function CardInfoPopup({ league, cardId, rating, onClose }: { league: string; cardId: number; rating?: number; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null)
  const [info, setInfo] = useState<Info | null>(null)
  const [err, setErr] = useState('')
  useEffect(() => {
    rpc<Detail>('catalog_card_detail', { p_id: cardId }).then(setD).catch((e) => setErr(errorMessage(e)))
    rpc<Info>('league_card_info', { p_league: league, p_card: cardId }).then(setInfo).catch((e) => setErr(errorMessage(e)))
  }, [league, cardId])
  const mult = d?.rarity?.stat_multiplier ?? 1
  const avg = d?.stats ? Math.round((d.stats.total * mult) / STATS.length) : null
  return (
    <Popup title={d?.card.name ?? 'Personaje'} wide onClose={onClose}>
      {err && <p className="error" role="alert">{err}</p>}
      {!d && !err && <p>Cargando…</p>}
      {d && (
        <div className="info-pop">
          <div className="info-head">
            <Portrait url={d.card.image_url} name={d.card.name} element={d.card.element} />
            <div>
              <p className="row"><RarityTag rarity={d.rarity} /><ElementChip element={d.card.element} /><span className="chip">{POSITIONS[d.card.position]}</span><span className="chip">{d.card.game_code}</span></p>
              <p>Media: <strong className="big-rating">{rating ?? avg ?? '—'}</strong>{avg !== null && rating !== undefined && rating !== avg && <small className="muted"> (media de estadísticas {avg})</small>}</p>
              {info?.saved && <p>Nivel <strong>{info.level}</strong> en esta liga · {info.matches_played} partidos · {info.goals} goles · {info.fantasy_points} puntos</p>}
            </div>
          </div>
          {d.stats && (
            <section>
              <h3>Estadísticas {mult !== 1 && <small>(×{mult.toLocaleString('es-ES')} por rareza)</small>}</h3>
              {STATS.map(([k, label]) => {
                const v = Math.round(d.stats![k] * mult)
                return <div className="stat" key={k}><span>{label}</span><div className="bar"><i style={{ width: `${Math.min(100, (v / 140) * 100)}%` }} /></div><b>{v}</b></div>
              })}
            </section>
          )}
          <section>
            {info?.saved && info.techniques && info.techniques.length > 0 ? (
              <>
                <h3>Técnicas que tiene en esta liga</h3>
                <ul className="plain">{info.techniques.map((t) => <li key={t.id}><strong>{t.name}</strong> <span className="chip">{TECH_TYPES[t.type]}</span> <span className="meta">Potencia {t.power}</span></li>)}</ul>
                <p className="muted">Conserva lo que aprendió con su anterior dueño. Si la fichas, podrás enseñarle más técnicas.</p>
              </>
            ) : (
              <>
                <h3>Técnicas</h3>
                <p className="muted">Al fichar esta carta se le asignan de 1 a 4 técnicas al azar de las que puede aprender (abajo). Después puedes enseñarle más con técnicas de tu inventario.</p>
              </>
            )}
            <h3>Puede aprender ({d.techniques.length})</h3>
            {d.techniques.length === 0 && <p className="muted">Este personaje no aprende supertécnicas.</p>}
            <ul className="plain">{d.techniques.map((t) => (
              <li key={t.id}><strong>{t.name}</strong> <span className="chip">{TECH_TYPES[t.type]}</span> <ElementChip element={t.element} />
                <span className="meta"> · Potencia {t.estimated ? '~' : ''}{t.power}</span></li>
            ))}</ul>
          </section>
          <p className="meta">{ELEMENTS[d.card.element]}</p>
        </div>
      )}
    </Popup>
  )
}
