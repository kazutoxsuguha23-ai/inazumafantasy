import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

let db: PGlite
let admin: string, ana: string, bea: string, cai: string, liga: string, eAna: string
const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const k = Object.keys(args)
  const f = await como<{ r: any }>(db, uid, `select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}${typeof args[x] === 'object' ? '::jsonb' : ''}`).join(', ')}) as r`, k.map((x) => (typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])))
  return f[0].r
}
const eventos = (uid: string) => como<{ league_id: string; ver: string }>(db, uid, 'select league_id, ver from public.league_events')

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); cai = await registrar(db, 'cai')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, cai]])
  liga = await rpc(ana, 'create_league', { p_name: 'Liga Directo', p_squad_name: 'Ana FC', p_settings: {} })
  eAna = (await db.query<{ id: string }>("select id from public.squads where name = 'Ana FC'")).rows[0].id
})

test('los cambios de una liga avisan a sus miembros y al admin, y a nadie más', async () => {
  const v0 = Number((await eventos(ana))[0].ver)
  await rpc(admin, 'admin_adjust_budget', { p_squad: eAna, p_amount: 5000 })
  assert.ok(Number((await eventos(ana))[0].ver) > v0)
  assert.equal((await eventos(admin)).length, 1)
  assert.equal((await eventos(cai)).length, 0)
  const cod = (await rpc(ana, 'league_detail', { p_league: liga })).league.invite_code
  const v1 = Number((await eventos(ana))[0].ver)
  await rpc(bea, 'join_league', { p_code: cod, p_name: 'Bea FC' })
  assert.ok(Number((await eventos(ana))[0].ver) > v1)
})

test('al borrar la liga desaparece su aviso sin errores', async () => {
  await rpc(admin, 'admin_delete_league', { p_league: liga })
  assert.equal((await db.query('select 1 from public.league_events')).rows.length, 0)
})
