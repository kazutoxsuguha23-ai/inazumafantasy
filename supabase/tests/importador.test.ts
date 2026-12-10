import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { crearBase } from './entorno.ts'
import { upsertar, leerCatalogo } from './cargar.ts'
import { TABLAS } from '../../scripts/catalogo/tablas.ts'
import { importar } from '../../scripts/catalogo/importar.ts'

test('el importador sube todo por la API, es repetible y usa la clave sin exponerla', async () => {
  const db = await crearBase()
  const vistas: { auth: string | undefined; apikey: string | undefined }[] = []
  let fallos = 1
  const servidor = createServer(async (req, res) => {
    let raw = ''; for await (const c of req) raw += c
    vistas.push({ auth: req.headers.authorization, apikey: req.headers.apikey as string })
    const ruta = new URL(req.url!, 'http://x')
    const fin = (code: number, cuerpo: unknown = '') => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(typeof cuerpo === 'string' ? cuerpo : JSON.stringify(cuerpo)) }
    if (req.headers.apikey !== 'sb_secret_prueba') return fin(401, { message: 'clave' })
    if (fallos-- > 0) return fin(503, { message: 'ocupado' })
    try {
      if (ruta.pathname === '/rest/v1/rpc/recompute_catalog') return fin(200, (await db.query<{ r: unknown }>('select public.recompute_catalog() as r')).rows[0].r)
      const t = TABLAS.find((x) => ruta.pathname === `/rest/v1/${x.nombre}`)
      if (!t) return fin(404)
      assert.equal(req.headers.prefer, 'resolution=merge-duplicates,return=minimal')
      assert.equal(ruta.searchParams.get('on_conflict'), t.clave.join(','))
      await upsertar(db, t.nombre, JSON.parse(raw), [...t.clave])
      fin(201)
    } catch (e) { fin(400, { message: (e as Error).message }) }
  })
  await new Promise<void>((ok) => servidor.listen(0, ok))
  const url = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}/`
  try {
    const lineas: string[] = []
    const r1 = await importar({ url, clave: 'sb_secret_prueba', log: (m) => lineas.push(m) })
    assert.equal(r1.playable, 5283); assert.equal(r1.teams_ready, 181)
    assert.ok(lineas.some((l) => l.startsWith('cards: 5460')))
    assert.ok(vistas.every((v) => v.auth === undefined), 'las claves sb_ no se envían como Authorization')
    const catalogo = leerCatalogo()
    for (const t of TABLAS) assert.equal((await db.query<{ n: number }>(`select count(*)::int as n from public.${t.nombre}${t.nombre === 'official_teams' ? " where id <> 'restos'" : t.nombre === 'official_team_cards' ? " where team_id <> 'restos'" : ''}`)).rows[0].n, catalogo[t.nombre].length)
    assert.deepEqual(await importar({ url, clave: 'sb_secret_prueba', log: () => {} }), r1)
    await assert.rejects(importar({ url, clave: 'mala', log: () => {} }), /401/)
  } finally { servidor.close() }
})
