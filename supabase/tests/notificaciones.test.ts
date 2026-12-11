import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, cris: string
let liga: string, liga2: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${Array.isArray(args[k]) ? '::bigint[]' : ''}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows
const inbox = (uid: string) => rpc(uid, 'my_notifications', { p_limit: 100 })

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); cris = await registrar(db, 'cris')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, cris]])
  liga = await rpc(admin, 'admin_create_league', { p_name: 'Liga Uno' })
  liga2 = await rpc(admin, 'admin_create_league', { p_name: 'Liga Dos' })
  for (const [u, n] of [[ana, 'Ana FC'], [bea, 'Bea FC']] as const) await rpc(u, 'create_squad', { p_league: liga, p_name: n })
  await rpc(cris, 'create_squad', { p_league: liga2, p_name: 'Cris FC' })
  await rpc(ana, 'market_state', { p_league: liga })
  for (const u of [ana, bea, cris]) await rpc(u, 'mark_notifications_read')
})

test('abrir una puja avisa a los demás participantes de esa liga, no a quien la abre ni a otras ligas', async () => {
  const m = await rpc(ana, 'market_state', { p_league: liga })
  const o = m.cards[0]
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  const b = await inbox(bea), a = await inbox(ana), c = await inbox(cris)
  assert.equal(b.unread, 1); assert.equal(b.rows[0].kind, 'auction_opened')
  assert.match(b.rows[0].title, /Liga Uno/); assert.match(b.rows[0].body, /Ana FC ha iniciado una puja por/)
  assert.equal(b.rows[0].link, `/liga/${liga}/pujas`)
  assert.equal(a.unread, 0); assert.equal(c.unread, 0)
})

test('si te superan, te avisa a ti; el ganador recibe aviso al cerrarse la puja', async () => {
  const o = (await rpc(bea, 'market_state', { p_league: liga })).cards.find((c: Fila) => c.auction)
  await rpc(bea, 'place_bid', { p_listing: o.listing_id, p_amount: Number(o.min_bid) + 20000 })
  const a = await inbox(ana)
  assert.equal(a.unread, 1); assert.equal(a.rows[0].kind, 'outbid'); assert.match(a.rows[0].body, /Bea FC ha pujado/)
  await db.query("update public.market_listings set auction_ends_at = now() - interval '1 second' where id = $1", [o.listing_id])
  await q('select league_tick_all()')
  const b = await inbox(bea)
  assert.ok(b.rows.some((r: Fila) => r.kind === 'auction_won' && r.body.includes(o.name)), 'el ganador es avisado')
  assert.equal((await inbox(ana)).rows.filter((r: Fila) => r.kind === 'auction_won').length, 0)
})

test('pagar el precio completo avisa al líder de la puja', async () => {
  const o = (await rpc(ana, 'market_state', { p_league: liga })).cards.find((c: Fila) => !c.auction)
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  await rpc(bea, 'buy_card', { p_listing: o.listing_id })
  assert.ok((await inbox(ana)).rows.some((r: Fila) => r.kind === 'auction_closed'))
})

test('marcar como leídas: todas o solo algunas; y cada uno solo ve las suyas', async () => {
  const b = await inbox(bea)
  assert.ok(b.unread >= 2)
  assert.equal(await rpc(bea, 'mark_notifications_read', { p_ids: [b.rows[0].id] }), 1)
  assert.equal((await inbox(bea)).unread, b.unread - 1)
  assert.equal(await rpc(ana, 'mark_notifications_read', { p_ids: [b.rows[1].id] }), 0, 'no se pueden tocar las de otro')
  await rpc(bea, 'mark_notifications_read')
  assert.equal((await inbox(bea)).unread, 0)
  assert.ok((await como<Fila>(db, bea, 'select * from public.notifications')).every((r: Fila) => r.user_id === bea))
  await assert.rejects(como(db, bea, 'update public.notifications set read_at = null'), /permission denied/)
  await assert.rejects(como(db, bea, "insert into public.notifications (user_id, kind, title) values ($1, 'x', 'y')", [bea]), /permission denied/)
})

test('las notificaciones llegan de todas las ligas en la misma bandeja', async () => {
  const o = (await rpc(cris, 'market_state', { p_league: liga2 })).cards[0]
  await rpc(admin, 'create_squad', { p_league: liga2, p_name: 'Jefe FC' })
  await rpc(cris, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  const j = await inbox(admin)
  assert.ok(j.rows.some((r: Fila) => /Liga Dos/.test(r.title)))
})

test('borrar un usuario borra sus notificaciones sin errores', async () => {
  await db.query('delete from auth.users where id = $1', [bea])
  assert.equal((await q('select count(*)::int n from public.notifications where user_id = $1', [bea]))[0].n, 0)
})
