import { useState } from 'react'
import { errorMessage } from '../../lib/errors'
import { ELEMENTS, TECH_TYPES, formatMoney, type TechniqueRow } from '../../lib/catalog'
import { Credits, ElementChip, Select, useDebounced, usePaged } from './parts'

export function TechniquesPage() {
  const [text, setText] = useState('')
  const [type, setType] = useState('')
  const [element, setElement] = useState('')
  const q = useDebounced(text)
  const { rows, total, loading, error, canMore, loadMore } = usePaged<TechniqueRow>('catalog_search_techniques', {
    p_search: q || null, p_type: type || null, p_element: element || null, p_only_learnable: true,
  })
  return (
    <>
      <h1>Técnicas</h1>
      <div className="filters">
        <label className="filter wide">Buscar<input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Nombre de la técnica" /></label>
        <Select label="Tipo" value={type} onChange={setType}><option value="">Todos</option>{Object.entries(TECH_TYPES).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
        <Select label="Elemento" value={element} onChange={setElement}><option value="">Todos</option>{Object.entries(ELEMENTS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}</Select>
      </div>
      {error ? <p className="message error" role="alert">{errorMessage(error)}</p> : null}
      <p className="count" aria-live="polite">{loading && !rows.length ? 'Cargando…' : `${total.toLocaleString('es-ES')} técnicas`}</p>
      <ul className="users">
        {rows.map((t) => (
          <li key={t.id} className="card user">
            <div>
              <strong>{t.name}</strong>
              <small>{TECH_TYPES[t.type]} · Potencia {t.power_estimated ? '~' : ''}{t.power} · Coste {t.cost} · Precio {formatMoney(t.price)}</small>
              <small>La aprenden {t.learner_count.toLocaleString('es-ES')} personajes</small>
            </div>
            <ElementChip element={t.element} />
          </li>
        ))}
      </ul>
      {canMore && <p className="more"><button type="button" onClick={loadMore}>Cargar más</button></p>}
      <Credits />
    </>
  )
}
