// Sube el catálogo a Supabase por la API REST y recalcula rarezas, precios y equipos.
// Uso: SUPABASE_URL=... SUPABASE_SECRET_KEY=... node --experimental-strip-types scripts/catalogo/importar.ts
import { readFileSync } from 'node:fs'
import { TABLAS } from './tablas.ts'

type Opciones = { url: string; clave: string; dir?: URL; lote?: number; log?: (m: string) => void; fetchFn?: typeof fetch }

export async function importar({ url, clave, dir = new URL('../../data/catalogo/', import.meta.url), lote = 500, log = console.log, fetchFn = fetch }: Opciones) {
  const base = url.replace(/\/+$/, '')
  // Las claves nuevas (sb_secret_...) van solo en "apikey"; las antiguas (JWT) también en "Authorization".
  const cabeceras: Record<string, string> = { apikey: clave, 'Content-Type': 'application/json' }
  if (!clave.startsWith('sb_')) cabeceras.Authorization = `Bearer ${clave}`

  async function pedir(ruta: string, cuerpo: unknown, extra: Record<string, string> = {}) {
    for (let intento = 1; ; intento++) {
      const r = await fetchFn(`${base}/rest/v1/${ruta}`, { method: 'POST', headers: { ...cabeceras, ...extra }, body: JSON.stringify(cuerpo) })
      if (r.ok) return r
      if ((r.status === 429 || r.status >= 500) && intento < 4) { await new Promise((ok) => setTimeout(ok, 1000 * intento)); continue }
      throw new Error(`Supabase respondió ${r.status} en ${ruta}: ${(await r.text()).slice(0, 300)}`)
    }
  }

  for (const t of TABLAS) {
    const filas: Record<string, unknown>[] = JSON.parse(readFileSync(new URL(t.archivo, dir), 'utf8'))
    for (let i = 0; i < filas.length; i += lote) {
      await pedir(`${t.nombre}?on_conflict=${t.clave.join(',')}`, filas.slice(i, i + lote), { Prefer: 'resolution=merge-duplicates,return=minimal' })
    }
    log(`${t.nombre}: ${filas.length} filas`)
  }
  const resumen = await (await pedir('rpc/recompute_catalog', {})).json()
  log(`Recalculado: ${JSON.stringify(resumen)}`)
  return resumen
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const { SUPABASE_URL: url, SUPABASE_SECRET_KEY: clave } = process.env
  if (!url || !clave) { console.error('Faltan SUPABASE_URL o SUPABASE_SECRET_KEY.'); process.exit(1) }
  importar({ url, clave }).catch((e) => { console.error(e.message); process.exit(1) })
}
