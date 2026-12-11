import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string
let liga: string, eAna: string, eBea: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows
const mercado = (uid: string) => rpc(uid, 'market_state', { p_league: liga })
const saldo = async (e: string) => Number((await q('select budget from public.squads where id = $1', [e]))[0].budget)
const oferta = async (i = 0) => (await mercado(ana)).cards.filter((c: Fila) => !c.auction)[i]
// Ajusta el saldo dejando apunte en el historial (como haría un ajuste real), para que el historial siga cuadrando.
const fijar = async (e: string, n: number) => { const d = n - (await saldo(e)); await q("select public._log_tx($1, 'adjustment', $2, null, null, 'prueba', null)", [e, d]) }
const cuadra = async (e: string) => assert.equal(Number((await q('select coalesce(sum(amount),0) s from public.economy_transactions where squad_id = $1', [e]))[0].s), await saldo(e), 'el historial suma el saldo')

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea]])
  liga = await rpc(admin, 'admin_create_league', { p_name: 'Liga Pujas' })
  eAna = await rpc(ana, 'create_squad', { p_league: liga, p_name: 'Ana FC' })
  eBea = await rpc(bea, 'create_squad', { p_league: liga, p_name: 'Bea FC' })
  await mercado(ana)
  await fijar(eAna, 100000000); await fijar(eBea, 100000000)
})

test('una puja se abre con el mínimo, retiene el dinero y dura el tiempo configurado', async () => {
  const o = await oferta(); const antes = await saldo(eAna)
  assert.ok(o.min_bid < o.price)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid - 10000 }), /puja_baja/)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.price }), /usa_fichar/)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: 0 }), /puja_invalida/)
  const r = await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  assert.equal(await saldo(eAna), antes - Number(o.min_bid), 'el dinero queda retenido')
  const minutos = (new Date(r.ends_at).getTime() - Date.now()) / 60000
  assert.ok(minutos > 14 && minutos <= 15.01, `dura 15 minutos (${minutos})`)
  const m = (await mercado(bea)).cards.find((c: Fila) => c.listing_id === o.listing_id)
  assert.equal(Number(m.auction.top_bid), Number(o.min_bid)); assert.equal(m.auction.top_is_me, false)
  assert.equal(m.auction.top_name, 'Ana FC')
  assert.equal(Number(m.min_bid), Number(o.min_bid) + 10000)
  await cuadra(eAna)
})

test('superar una puja devuelve el dinero al anterior; no se puede pujar menos ni contra uno mismo', async () => {
  const o = (await mercado(bea)).cards.find((c: Fila) => c.auction)
  const antesAna = await saldo(eAna), antesBea = await saldo(eBea)
  await assert.rejects(rpc(bea, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid - 1 }), /puja_baja/)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid + 50000 }), /ya_eres_el_mejor/)
  await rpc(bea, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid + 50000 })
  assert.equal(await saldo(eAna), antesAna + Number(o.auction.top_bid), 'Ana recupera lo retenido')
  assert.equal(await saldo(eBea), antesBea - (Number(o.min_bid) + 50000))
  await fijar(eAna, 5)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid + 100000 }), /saldo_insuficiente/)
  await fijar(eAna, 100000000)
})

test('al vencer gana la puja más alta, paga lo pujado y la carta llega con técnicas', async () => {
  const o = (await mercado(bea)).cards.find((c: Fila) => c.auction)
  const ganadoPor = Number(o.auction.top_bid), antes = await saldo(eBea)
  await db.query("update public.market_listings set auction_ends_at = now() - interval '1 second' where id = $1", [o.listing_id])
  const tarde = await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: ganadoPor + 20000 })
  assert.equal(tarde.ended, true, 'fuera de tiempo: se avisa y la puja se cierra')
  assert.equal((await q('select squad_id from public.squad_cards where league_id = $1 and card_id = $2', [liga, o.card_id]))[0].squad_id, eBea)
  assert.equal(await saldo(eBea), antes, 'no se cobra dos veces')
  assert.equal(Number((await q('select acquired_for from public.squad_cards where card_id = $1 and league_id = $2', [o.card_id, liga]))[0].acquired_for), ganadoPor)
  assert.equal((await q('select count(*)::int n from public.market_listings where id = $1', [o.listing_id]))[0].n, 0)
  const h = await rpc(bea, 'economy_history', { p_league: liga })
  assert.ok(h.rows.some((r: Fila) => r.kind === 'auction_win' && r.card_name === o.name))
  await cuadra(eAna); await cuadra(eBea)
})

test('pagar el precio completo cierra la puja y devuelve el dinero retenido', async () => {
  const o = await oferta(); const antesAna = await saldo(eAna), antesBea = await saldo(eBea)
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  await rpc(bea, 'buy_card', { p_listing: o.listing_id })
  assert.equal(await saldo(eAna), antesAna, 'Ana recupera su puja')
  assert.equal(await saldo(eBea), antesBea - Number(o.price))
  assert.equal((await q('select squad_id from public.squad_cards where league_id = $1 and card_id = $2', [liga, o.card_id]))[0].squad_id, eBea)
  await assert.rejects(rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid }), /ya_fichado/)
  await cuadra(eAna); await cuadra(eBea)
})

test('el líder de una puja puede fichar la carta al precio completo (se le devuelve su retención primero)', async () => {
  const o = await oferta()
  await fijar(eAna, Number(o.price) + 10000)
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  await rpc(ana, 'buy_card', { p_listing: o.listing_id })
  assert.equal(await saldo(eAna), 10000)
  await fijar(eAna, 100000000)
})

test('las pujas en curso sobreviven a la renovación del mercado y cuentan para su tamaño', async () => {
  const o = await oferta()
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  await rpc(admin, 'admin_market_refresh', { p_league: liga })
  const m = await mercado(bea)
  assert.equal(m.cards.length, 12)
  assert.ok(m.cards.some((c: Fila) => c.listing_id === o.listing_id && c.auction), 'la puja sigue')
  await db.query("update public.leagues set market_next_at = now() - interval '1 minute' where id = $1", [liga])
  assert.ok((await mercado(bea)).cards.some((c: Fila) => c.listing_id === o.listing_id && c.auction), 'también tras el ciclo')
})

test('el flujo programado cierra las pujas vencidas aunque nadie abra el mercado', async () => {
  const o = (await mercado(bea)).cards.find((c: Fila) => c.auction)
  await db.query("update public.market_listings set auction_ends_at = now() - interval '1 minute' where id = $1", [o.listing_id])
  await q('select league_tick_all()')
  assert.equal((await q('select squad_id from public.squad_cards where league_id = $1 and card_id = $2', [liga, o.card_id]))[0].squad_id, eAna)
  await cuadra(eAna)
})

test('si el ganador tiene la plantilla llena se le devuelve el dinero y la carta vuelve a la liga', async () => {
  const o = await oferta(); const antes = await saldo(eAna)
  await rpc(ana, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  await db.query('update public.leagues set settings = settings || \'{"max_roster": 11}\' where id = $1', [liga])
  await db.query("update public.market_listings set auction_ends_at = now() - interval '1 second' where id = $1", [o.listing_id])
  await q('select league_tick_all()')
  assert.equal(await saldo(eAna), antes)
  assert.equal((await q('select count(*)::int n from public.squad_cards where league_id = $1 and card_id = $2', [liga, o.card_id]))[0].n, 0)
  await db.query("update public.leagues set settings = settings - 'max_roster' where id = $1", [liga])
})

test('ajustes de las pujas: duración y mínimos configurables y validados', async () => {
  await assert.rejects(rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { auction_minutes: 0 } }), /ajustes_invalidos/)
  await assert.rejects(rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { auction_min_percent: 100 } }), /ajustes_invalidos/)
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { auction_minutes: 30, auction_min_percent: 80, out_of_position_penalty: 15 } })
  const o = await oferta()
  assert.ok(Math.abs(Number(o.min_bid) - Math.ceil(Number(o.price) * 0.8 / 10000) * 10000) < 1)
  const r = await rpc(bea, 'place_bid', { p_listing: o.listing_id, p_amount: o.min_bid })
  assert.ok((new Date(r.ends_at).getTime() - Date.now()) / 60000 > 29)
  assert.equal((await rpc(ana, 'squad_detail', { p_squad: eAna })).squad.out_of_position_penalty, 15)
})

test('borrar al líder de una puja no rompe nada: la carta vuelve a la liga', async () => {
  const o = (await mercado(ana)).cards.find((c: Fila) => c.auction)
  await db.query('delete from auth.users where id = $1', [bea])
  await db.query("update public.market_listings set auction_ends_at = now() - interval '1 second' where id = $1", [o.listing_id])
  await q('select league_tick_all()')
  assert.equal((await q('select count(*)::int n from public.market_listings where id = $1', [o.listing_id]))[0].n, 0)
  assert.equal((await q('select count(*)::int n from public.squad_cards where league_id = $1 and card_id = $2', [liga, o.card_id]))[0].n, 0)
})
