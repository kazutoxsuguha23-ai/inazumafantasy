import { useState } from 'react'
import { POSITIONS } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import { Portrait, useDebounced, usePaged } from '../catalog/parts'

type Row = { id: number; name: string; image_url: string | null; position: string; element: string; game_code: string; team_main: string | null; total_count: number }
export type PickedCard = { id: number; name: string }

/** Botón que abre una ventana con buscador para elegir una carta. */
export function CardPicker({ label, value, onChange, optional }: { label: string; value: PickedCard | null; onChange: (c: PickedCard | null) => void; optional?: boolean }) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const q = useDebounced(text)
  const { rows, total, loading, error, canMore, loadMore } = usePaged<Row>('catalog_search_cards', {
    p_search: q || null, p_game: null, p_position: null, p_element: null, p_rarity: null, p_team: null, p_only_ready: false, p_include_staff: false, p_sort: 'name',
  })
  return (
    <div className="picker">
      <span className="picker-label">{label}</span>
      <div className="toolbar">
        <button type="button" onClick={() => setOpen(true)}>{value ? `${value.name} (nº ${value.id})` : 'Elegir carta…'}</button>
        {value && optional && <button type="button" onClick={() => onChange(null)} aria-label="Quitar selección">Quitar</button>}
      </div>
      {open && (
        <Popup title="Elegir una carta" wide onClose={() => setOpen(false)}>
          <label>Buscar por nombre o apodo<input type="search" autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder="Escribe para buscar" /></label>
          {error != null && <p className="error" role="alert">{errorMessage(error)}</p>}
          <p className="muted">{loading && rows.length === 0 ? 'Buscando…' : `${total} cartas`}</p>
          <ul className="pick-list">
            {rows.map((c) => (
              <li key={c.id}>
                <button type="button" className="pick-row" onClick={() => { onChange({ id: c.id, name: c.name }); setOpen(false) }}>
                  <Portrait url={c.image_url} name={c.name} element={c.element} />
                  <span><strong>{c.name}</strong><small className="muted">{POSITIONS[c.position]} · {c.game_code}{c.team_main ? ` · ${c.team_main}` : ''} · nº {c.id}</small></span>
                </button>
              </li>
            ))}
          </ul>
          {canMore && <button type="button" onClick={loadMore}>Cargar más</button>}
        </Popup>
      )}
    </div>
  )
}
