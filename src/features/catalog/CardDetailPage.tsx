import { useEffect, useState, type FormEvent } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { ELEMENTS, POSITIONS, STATS, TECH_TYPES, formatMoney, rpc, type Rarity } from '../../lib/catalog'
import { useAuth } from '../auth/AuthProvider'
import { ElementChip, Portrait, RarityTag, useFilters } from './parts'

type Detail = {
  card: Record<string, any>; rarity: (Pick<Rarity, 'id' | 'name' | 'color'> & { stat_multiplier: number }) | null; stats: Record<string, number> | null
  teams: { id: string; name: string; ready: boolean }[]
  techniques: { id: string; name: string; type: string; element: string | null; power: number; estimated: boolean; cost: number; learn_level: number | null; learn_story: boolean; description: string | null }[]
  versions: { id: number; name: string; game_code: string; image_url: string | null; team_main: string | null }[]
}

export function CardDetailPage() {
  const { id } = useParams()
  const { profile } = useAuth()
  const [d, setD] = useState<Detail | null>(null)
  const [error, setError] = useState('')
  const load = () => rpc<Detail>('catalog_card_detail', { p_id: Number(id) }).then((x) => { setD(x); setError('') }).catch((e) => setError(errorMessage(e)))
  useEffect(() => { setD(null); load() }, [id]) // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <><p className="message error" role="alert">{error}</p><Link to="/personajes">Volver a personajes</Link></>
  if (!d) return <p>Cargando…</p>
  const { card: c, rarity, stats } = d
  const mult = rarity?.stat_multiplier ?? 1

  return (
    <>
      <p><Link to="/personajes">← Personajes</Link></p>
      <section className="detail" style={{ '--rar': rarity?.color ?? 'var(--line)' } as React.CSSProperties}>
        <Portrait url={c.image_url} name={c.name} element={c.element} />
        <div>
          <h1>{c.name}</h1>
          {c.nickname && <p className="meta">«{c.nickname}»</p>}
          <p className="row"><RarityTag rarity={rarity} /><ElementChip element={c.element} /><span className="chip">{POSITIONS[c.position]}</span><span className="chip">{c.game_code}</span></p>
          <p>Valor: <strong className="money">{formatMoney(c.value)}</strong>{c.value_locked && <small> (fijado por un administrador)</small>}</p>
          {c.description && <p>{c.description}</p>}
          {!c.is_playable && <p className="message info">Este personaje es personal del equipo ({c.role}) y no se puede fichar.</p>}
          {c.is_playable && !c.in_ready_team && <p className="message info">No pertenece a ningún equipo que pueda jugar partidos oficiales.</p>}
        </div>
      </section>

      {stats && (
        <section className="card">
          <h2>Estadísticas {mult !== 1 && <small>(con ×{mult.toLocaleString('es-ES')} de rareza)</small>}</h2>
          {STATS.map(([k, label]) => {
            const boosted = Math.round(stats[k] * mult)
            return (
              <div className="stat" key={k}><span>{label}</span><div className="bar"><i style={{ width: `${Math.min(100, (boosted / 140) * 100)}%` }} /></div><b>{boosted}</b></div>
            )
          })}
          <p className="meta">Total: {Math.round(stats.total * mult)} · Estadísticas base a nivel 50: {stats.total}</p>
        </section>
      )}

      <section className="card">
        <h2>Técnicas que puede aprender ({d.techniques.length})</h2>
        {d.techniques.length === 0 && <p>Este personaje no aprende supertécnicas.</p>}
        <ul className="plain">
          {d.techniques.map((t) => (
            <li key={t.id}>
              <strong>{t.name}</strong> <span className="chip">{TECH_TYPES[t.type]}</span> <ElementChip element={t.element} />
              <span className="meta"> · Potencia {t.estimated ? '~' : ''}{t.power} · Coste {t.cost} · {t.learn_story ? 'por historia' : t.learn_level ? `nivel ${t.learn_level}` : 'sin nivel'}</span>
            </li>
          ))}
        </ul>
      </section>

      <section className="card">
        <h2>Equipos oficiales</h2>
        {d.teams.length ? <p className="row">{d.teams.map((t) => <Link key={t.id} className="chip" to={`/personajes?team=${t.id}`}>{t.name}</Link>)}</p> : <p>Sin equipo oficial.</p>}
      </section>

      {d.versions.length > 0 && (
        <section className="card">
          <h2>Otras versiones</h2>
          <ul className="grid small">
            {d.versions.map((v) => (
              <li key={v.id}><Link to={`/personajes/${v.id}`} className="tile"><Portrait url={v.image_url} name={v.name} /><strong>{v.game_code}</strong><span className="meta">{v.team_main}</span></Link></li>
            ))}
          </ul>
        </section>
      )}

      {profile?.role === 'admin' && <AdminEditor card={c} onSaved={load} />}
    </>
  )
}

function AdminEditor({ card, onSaved }: { card: Record<string, any>; onSaved: () => void }) {
  const filters = useFilters()
  const [rarity, setRarity] = useState<string>(card.rarity_id ?? '')
  const [value, setValue] = useState(String(card.value))
  const [active, setActive] = useState(true)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function save(e: FormEvent) {
    e.preventDefault()
    const { error } = await supabase.rpc('admin_update_card', {
      p_card: card.id, p_rarity: rarity && rarity !== card.rarity_id ? rarity : null,
      p_value: Number(value) !== Number(card.value) ? Number(value) : null, p_active: active ? null : false,
    })
    if (error) return setMsg({ ok: false, text: errorMessage(error) })
    setMsg({ ok: true, text: active ? 'Guardado.' : 'Carta desactivada.' }); onSaved()
  }
  return (
    <form className="card" onSubmit={save}>
      <h2>Administrar carta</h2>
      <label>Rareza<select value={rarity} onChange={(e) => setRarity(e.target.value)}>{filters?.rarities.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
      <label>Valor<input type="number" min={0} step={10000} value={value} onChange={(e) => setValue(e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> Activa (desmarca para ocultarla del juego)</label>
      {msg && <p className={`message ${msg.ok ? 'info' : 'error'}`} role="status">{msg.text}</p>}
      <button className="primary">Guardar</button>
      <p className="meta">Lo que cambies aquí queda fijado: los recálculos de rarezas no lo pisan.</p>
    </form>
  )
}
export { ELEMENTS }
