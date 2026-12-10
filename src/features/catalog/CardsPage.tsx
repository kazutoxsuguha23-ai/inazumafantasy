import { useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { errorMessage } from '../../lib/errors'
import { ELEMENTS, POSITIONS, formatMoney, type CardRow } from '../../lib/catalog'
import { Credits, ElementChip, Portrait, Select, useDebounced, useFilters, usePaged } from './parts'

export function CardsPage() {
  const [params, setParams] = useSearchParams()
  const filters = useFilters()
  const get = (k: string) => params.get(k) ?? ''
  const [text, setText] = useState(get('q'))
  const q = useDebounced(text)

  const set = (k: string, v: string) => setParams((p) => { const n = new URLSearchParams(p); v ? n.set(k, v) : n.delete(k); return n }, { replace: true })
  const args = {
    p_search: q || null, p_game: get('game') || null, p_position: get('pos') || null, p_element: get('el') || null,
    p_rarity: get('rar') || null, p_team: get('team') || null, p_only_ready: get('ready') === '1',
    p_include_staff: false, p_sort: get('sort') || 'name',
  }
  const { rows, total, loading, error, canMore, loadMore } = usePaged<CardRow>('catalog_search_cards', args)
  const rarity = (id: string | null) => filters?.rarities.find((r) => r.id === id)

  return (
    <>
      <h1>Personajes</h1>
      <div className="filters">
        <label className="filter wide">Buscar
          <input type="search" value={text} onChange={(e) => { setText(e.target.value); set('q', e.target.value.trim()) }} placeholder="Nombre o apodo" />
        </label>
        <Select label="Juego" value={get('game')} onChange={(v) => set('game', v)}>
          <option value="">Todos</option>{filters?.games.map((g) => <option key={g.code} value={g.code}>{g.name}</option>)}
        </Select>
        <Select label="Posición" value={get('pos')} onChange={(v) => set('pos', v)}>
          <option value="">Todas</option>{Object.entries(POSITIONS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Select>
        <Select label="Elemento" value={get('el')} onChange={(v) => set('el', v)}>
          <option value="">Todos</option>{Object.entries(ELEMENTS).filter(([k]) => k !== 'void').map(([k, n]) => <option key={k} value={k}>{n}</option>)}
        </Select>
        <Select label="Rareza" value={get('rar')} onChange={(v) => set('rar', v)}>
          <option value="">Todas</option>{filters?.rarities.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
        </Select>
        <Select label="Equipo" value={get('team')} onChange={(v) => set('team', v)}>
          <option value="">Todos</option>{filters?.teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </Select>
        <Select label="Ordenar por" value={get('sort') || 'name'} onChange={(v) => set('sort', v === 'name' ? '' : v)}>
          <option value="name">Nombre</option><option value="value">Valor</option><option value="total">Estadísticas</option>
        </Select>
        <label className="check"><input type="checkbox" checked={get('ready') === '1'} onChange={(e) => set('ready', e.target.checked ? '1' : '')} /> Solo equipos que juegan partidos</label>
      </div>

      {error ? <p className="message error" role="alert">{errorMessage(error)}</p> : null}
      <p className="count" aria-live="polite">{loading && !rows.length ? 'Cargando…' : `${total.toLocaleString('es-ES')} personajes`}</p>
      <ul className="grid">
        {rows.map((c) => {
          const r = rarity(c.rarity_id)
          return (
            <li key={c.id}>
              <Link to={`/personajes/${c.id}`} className="tile" style={{ '--rar': r?.color ?? 'var(--line)' } as React.CSSProperties}>
                <Portrait url={c.image_url} name={c.name} element={c.element} />
                <strong>{c.name}</strong>
                <span className="meta">{POSITIONS[c.position]} · {c.game_code}</span>
                <span className="row"><ElementChip element={c.element} /><span className="money">{formatMoney(c.value)}</span></span>
                <span className="meta">{r?.name} · {c.boosted_total}</span>
              </Link>
            </li>
          )
        })}
      </ul>
      {canMore && <p className="more"><button type="button" onClick={loadMore}>Cargar más</button></p>}
      {!loading && !rows.length && !error && <p>No hay personajes con esos filtros.</p>}
      <Credits />
    </>
  )
}
