// Carga el catálogo en la base de pruebas igual que lo haría el importador real (upsert por lotes).
import { readFileSync } from 'node:fs'
import type { PGlite } from '@electric-sql/pglite'
import { TABLAS } from '../../scripts/catalogo/tablas.ts'

/** Hace lo mismo que PostgREST con "Prefer: resolution=merge-duplicates": solo actualiza las columnas recibidas. */
export async function upsertar(db: PGlite, tabla: string, filas: Record<string, unknown>[], clave: string[]) {
  if (!filas.length) return
  const columnas = Object.keys(filas[0])
  const actualizar = columnas.filter((c) => !clave.includes(c))
  const sql =
    `insert into public.${tabla} (${columnas.join(', ')}) ` +
    `select ${columnas.join(', ')} from json_populate_recordset(null::public.${tabla}, $1::json) ` +
    `on conflict (${clave.join(', ')}) ` +
    (actualizar.length ? `do update set ${actualizar.map((c) => `${c} = excluded.${c}`).join(', ')}` : 'do nothing')
  await db.query(sql, [JSON.stringify(filas)])
}

export function leerCatalogo(dir = new URL('../../data/catalogo/', import.meta.url)) {
  return Object.fromEntries(TABLAS.map((t) => [t.nombre, JSON.parse(readFileSync(new URL(t.archivo, dir), 'utf8')) as Record<string, unknown>[]]))
}

export async function cargarCatalogo(db: PGlite) {
  const catalogo = leerCatalogo()
  for (const t of TABLAS) for (let i = 0; i < catalogo[t.nombre].length; i += 2000) await upsertar(db, t.nombre, catalogo[t.nombre].slice(i, i + 2000), [...t.clave])
  return catalogo
}

export async function recalcular(db: PGlite) {
  return (await db.query<{ r: Record<string, any> }>('select public.recompute_catalog() as r')).rows[0].r
}
