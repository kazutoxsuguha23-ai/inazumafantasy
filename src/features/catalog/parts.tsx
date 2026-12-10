import { useEffect, useState, type ReactNode } from 'react'
import { ELEMENTS, rpc, type Filters, type Rarity } from '../../lib/catalog'

export function Portrait({ url, name, element }: { url: string | null; name: string; element?: string }) {
  const [failed, setFailed] = useState(false)
  if (!url || failed) return <div className={`portrait fallback el-${element ?? 'none'}`} aria-label={name}>{name.slice(0, 1)}</div>
  return <img className="portrait" src={url} alt={name} loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(true)} />
}

export const ElementChip = ({ element }: { element: string | null }) =>
  element ? <span className={`chip el-${element}`}>{ELEMENTS[element]}</span> : null

export const RarityTag = ({ rarity }: { rarity?: Pick<Rarity, 'name' | 'color'> | null }) =>
  rarity ? <span className="chip" style={{ borderColor: rarity.color, color: rarity.color }}>{rarity.name}</span> : null

/** Carga juegos, rarezas y equipos una sola vez. */
export function useFilters() {
  const [filters, setFilters] = useState<Filters | null>(null)
  useEffect(() => { rpc<Filters>('catalog_filters').then(setFilters).catch(() => {}) }, [])
  return filters
}

export function Select({ label, value, onChange, children }: { label: string; value: string; onChange: (v: string) => void; children: ReactNode }) {
  return (
    <label className="filter">{label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>{children}</select>
    </label>
  )
}

export function Credits() {
  return (
    <p className="credits">
      Proyecto privado de fans, sin ánimo de lucro. Datos de personajes y técnicas de la API comunitaria de Zpidero, basada en
      Inazugle (LEVEL-5) y en Inazuma Eleven Wiki (CC BY-SA). Inazuma Eleven pertenece a LEVEL-5.
    </p>
  )
}

/** Lista paginada con "Cargar más": se reinicia cuando cambian los filtros. */
export function usePaged<T extends { total_count: number }>(fn: string, args: Record<string, unknown>, size = 40) {
  const key = JSON.stringify(args)
  const [rows, setRows] = useState<T[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<unknown>(null)
  const [more, setMore] = useState(0)

  useEffect(() => { setRows([]); setMore(0) }, [key])
  useEffect(() => {
    let live = true
    setLoading(true)
    rpc<T[]>(fn, { ...args, p_limit: size, p_offset: more * size })
      .then((page) => { if (live) { setRows((prev) => (more === 0 ? page : [...prev, ...page])); setTotal(page[0] ? Number(page[0].total_count) : more === 0 ? 0 : total); setError(null) } })
      .catch((e) => live && setError(e))
      .finally(() => live && setLoading(false))
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, more])

  return { rows, total, loading, error, canMore: rows.length < total && !loading, loadMore: () => setMore((m) => m + 1) }
}

export function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value)
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t) }, [value, ms])
  return v
}
