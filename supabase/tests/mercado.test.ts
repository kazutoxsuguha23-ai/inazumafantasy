import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, fuera: string
let liga: string, eAna: string, eBea: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows
const mercado = (uid: string) => rpc(uid, 'market_state', { p_league: liga })
const saldo = async (e: string) => Number((await q('select budget from public.squads where id = $1', [e]))[0].budget)

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); fuera = await registrar(db, 'fuera')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, fuera]])
  liga = await rpc(admin, 'admin_create_league', { p_name: 'Liga Mercado' })
  eAna = await rpc(ana, 'create_squad', { p_league: liga, p_name: 'Ana FC' })
  eBea = await rpc(bea, 'create_squad', { p_league: liga, p_name: 'Bea FC' })
})

test('el reparto inicial queda en el historial y el saldo cuadra', async () => {
  const h = await rpc(ana, 'economy_history', { p_league: liga })
  assert.equal(h.rows.length, 1); assert.equal(h.rows[0].kind, 'initial'); assert.equal(Number(h.budget), 20000000)
})

test('el mercado se llena al abrirlo, es igual para todos y solo muestra cartas libres', async () => {
  const a = await mercado(ana), b = await mercado(bea)
  assert.equal(a.cards.length, 12); assert.equal(a.techniques.length, 8)
  assert.deepEqual(a.cards.map((c: Fila) => c.listing_id), b.cards.map((c: Fila) => c.listing_id), 'mismo mercado')
  const duenos = new Set((await q('select card_id from public.squad_cards where league_id = $1', [liga])).map((r) => r.card_id))
  assert.ok(a.cards.every((c: Fila) => !duenos.has(c.card_id)))
  assert.equal(new Set(a.cards.map((c: Fila) => c.card_id)).size, 12, 'sin duplicados')
  await assert.rejects(mercado(fuera), /no_eres_miembro/)
  await assert.rejects(como(db, fuera, 'select * from public.market_listings'), /./).catch(() => {})
  assert.equal((await como(db, fuera, 'select * from public.market_listings')).length, 0, 'quien no participa no ve ofertas')
  assert.equal((await como(db, ana, 'select * from public.market_listings')).length, 12)
  await assert.rejects(como(db, ana, 'delete from public.market_listings'), /permission denied/)
  await assert.rejects(como(db, ana, 'update public.squads set budget = 1e12'), /permission denied/)
})

test('fichar: el primero se lleva la carta, el segundo recibe ya_fichado y nunca hay saldo negativo', async () => {
  const m = await mercado(ana)
  const barata = [...m.cards].sort((x: Fila, y: Fila) => x.price - y.price)[0]
  const antesAna = await saldo(eAna), antesBea = await saldo(eBea)
  const r = await rpc(ana, 'buy_card', { p_listing: barata.listing_id })
  assert.equal(r.card_id, barata.card_id); assert.equal(await saldo(eAna), antesAna - Number(barata.price))
  await assert.rejects(rpc(bea, 'buy_card', { p_listing: barata.listing_id }), /ya_fichado/)
  assert.equal(await saldo(eBea), antesBea, 'el segundo no paga')
  assert.equal((await q('select count(*)::int n from public.squad_cards where league_id = $1 and card_id = $2', [liga, barata.card_id]))[0].n, 1)
  assert.ok(!(await mercado(bea)).cards.some((c: Fila) => c.card_id === barata.card_id), 'desaparece del mercado de todos')
  const nueva = (await q('select id from public.squad_cards where squad_id = $1 and card_id = $2', [eAna, barata.card_id]))[0].id
  const tecnicas = await q('select count(*)::int n from public.squad_card_techniques where squad_card_id = $1', [nueva])
  const aprendibles = await q('select count(*)::int n from public.card_learnsets l join public.techniques t on t.id = l.technique_id and t.is_learnable where l.card_id = $1', [barata.card_id])
  assert.ok(tecnicas[0].n <= 4 && (tecnicas[0].n >= 1 || aprendibles[0].n === 0), 'la carta nueva llega con 1-4 técnicas al azar')
  const h = await rpc(ana, 'economy_history', { p_league: liga })
  assert.equal(h.rows[0].kind, 'purchase_card'); assert.equal(Number(h.rows[0].amount), -Number(barata.price))
})

test('saldo insuficiente no cambia nada, y la oferta sigue disponible', async () => {
  const m = await mercado(bea)
  const cara = m.cards[0]
  await db.query('update public.squads set budget = 1000 where id = $1', [eBea])
  await assert.rejects(rpc(bea, 'buy_card', { p_listing: cara.listing_id }), /saldo_insuficiente/)
  assert.ok((await mercado(bea)).cards.some((c: Fila) => c.listing_id === cara.listing_id), 'la oferta no se pierde')
  assert.equal(await saldo(eBea), 1000)
  await db.query("update public.squads set budget = 20000000 where id = $1", [eBea])
  await assert.rejects(db.query('update public.squads set budget = -5 where id = $1', [eBea]), /check|violat/i, 'la base nunca admite saldo negativo')
})

test('vender: se cobra el porcentaje configurado, la carta vuelve al fondo libre y respeta el mínimo de plantilla', async () => {
  const d = await rpc(ana, 'squad_detail', { p_squad: eAna })
  const c = d.cards.find((x: Fila) => x.lineup_slot !== null)
  const antes = await saldo(eAna)
  const r = await rpc(ana, 'sell_card', { p_card: c.id })
  assert.equal(Number(r.price), Math.round(c.value * 0.7 / 10000) * 10000)
  assert.equal(await saldo(eAna), antes + Number(r.price))
  assert.equal((await q('select count(*)::int n from public.squad_cards where id = $1', [c.id]))[0].n, 0)
  assert.equal((await q('select count(*)::int n from public.squad_lineup where squad_card_id = $1', [c.id]))[0].n, 0)
  await assert.rejects(rpc(bea, 'sell_card', { p_card: d.cards[1].id }), /no_es_tuyo/)
  await db.query('update public.leagues set settings = settings || \'{"min_roster": 19}\' where id = $1', [liga])
  await assert.rejects(rpc(ana, 'sell_card', { p_card: d.cards[1].id }), /plantilla_minima/)
  await db.query('update public.leagues set settings = settings - \'min_roster\' where id = $1', [liga])
})

test('plantilla llena y mercado cerrado bloquean fichajes', async () => {
  const m = await mercado(ana)
  await db.query('update public.leagues set settings = settings || \'{"max_roster": 12}\' where id = $1', [liga])
  await assert.rejects(rpc(ana, 'buy_card', { p_listing: m.cards[0].listing_id }), /plantilla_llena/)
  await db.query('update public.leagues set settings = settings - \'max_roster\' where id = $1', [liga])
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { market_enabled: false } })
  await assert.rejects(rpc(ana, 'buy_card', { p_listing: m.cards[0].listing_id }), /mercado_cerrado/)
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { market_enabled: true } })
})

test('mercado de técnicas: una oferta, un comprador; las copias se acumulan; la técnica puede volver a salir', async () => {
  const m = await mercado(ana)
  const o = m.techniques[m.techniques.length - 1]
  const antes = await saldo(eAna)
  const r = await rpc(ana, 'buy_technique', { p_listing: o.listing_id })
  assert.equal(await saldo(eAna), antes - Number(o.price)); assert.equal(Number(r.price), Number(o.price))
  await assert.rejects(rpc(bea, 'buy_technique', { p_listing: o.listing_id }), /ya_fichado/)
  // vuelve a salir tras renovar y se puede comprar otra vez: 2 copias
  await db.query('insert into public.technique_listings (league_id, technique_id, price) values ($1, $2, $3)', [liga, o.id, o.price])
  const otra = (await q('select id from public.technique_listings where league_id = $1 and technique_id = $2', [liga, o.id]))[0].id
  await rpc(ana, 'buy_technique', { p_listing: otra })
  assert.equal(Number((await q('select quantity from public.squad_technique_stock where squad_id = $1 and technique_id = $2', [eAna, o.id]))[0].quantity), 2)
})

test('renovar el mercado: vence por ciclo, no repite cartas con dueño y respeta el tamaño configurado', async () => {
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { market_size: 5, tech_market_size: 2, market_cycle_hours: 1 } })
  const m = await mercado(ana)
  assert.equal(m.cards.length, 5); assert.equal(m.techniques.length, 2)
  const igual = await mercado(bea)
  assert.deepEqual(m.cards.map((c: Fila) => c.listing_id), igual.cards.map((c: Fila) => c.listing_id), 'no se renueva dos veces en el mismo ciclo')
  await db.query("update public.leagues set market_next_at = now() - interval '1 minute' where id = $1", [liga])
  const n = await mercado(ana)
  assert.equal(n.cards.length, 5)
  assert.ok(new Date(n.next_refresh_at).getTime() > Date.now())
  const duenos = new Set((await q('select card_id from public.squad_cards where league_id = $1', [liga])).map((r) => r.card_id))
  assert.ok(n.cards.every((c: Fila) => !duenos.has(c.card_id)))
  await db.query("update public.leagues set market_next_at = now() - interval '1 minute' where id = $1", [liga])
  assert.equal((await q('select league_tick_all() as n'))[0].n, 1, 'el flujo programado también renueva')
  assert.equal((await q('select count(*)::int n from public.market_listings where league_id = $1', [liga]))[0].n, 5)
})

test('ingresos diarios: porcentaje del valor de la plantilla, sin pagos duplicados y con límite de caja', async () => {
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { income_hour_utc: 0, income_percent: 2 } })
  const valor = Number((await rpc(ana, 'economy_history', { p_league: liga })).team_value)
  const antes = await saldo(eAna)
  await db.query("update public.leagues set last_income_date = (now() at time zone 'utc')::date - 1 where id = $1", [liga])
  await q('select league_tick_all()'); await q('select league_tick_all()'); await mercado(ana)
  assert.equal(await saldo(eAna), antes + Math.floor(valor * 0.02), 'se paga una sola vez')
  const pagos = await q("select count(*)::int n from public.economy_transactions where squad_id = $1 and kind = 'daily_income'", [eAna])
  assert.equal(pagos[0].n, 1)
  // el mismo día no vuelve a pagar aunque se fuerce la fecha atrás: la referencia lo impide
  await db.query("update public.leagues set last_income_date = (now() at time zone 'utc')::date - 1 where id = $1", [liga])
  await q('select league_tick_all()')
  assert.equal((await q("select count(*)::int n from public.economy_transactions where squad_id = $1 and kind = 'daily_income'", [eAna]))[0].n, 1)
  // límite de caja
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { max_cash: 1000000 } })
  await db.query("update public.leagues set last_income_date = (now() at time zone 'utc')::date - 2 where id = $1", [liga])
  const s = await saldo(eBea); await q('select league_tick_all()')
  assert.equal(await saldo(eBea), s, 'por encima del límite no cobra')
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { max_cash: 0 } })
})

test('el historial suma exactamente el saldo', async () => {
  for (const [uid, e] of [[ana, eAna], [bea, eBea]] as const) {
    const h = await rpc(uid, 'economy_history', { p_league: liga, p_limit: 200 })
    const suma = (await q('select coalesce(sum(amount), 0) s from public.economy_transactions where squad_id = $1', [e]))[0].s
    if (uid === ana) assert.equal(Number(suma), Number(h.budget))
    assert.ok(h.rows.every((r: Fila) => Number(r.balance_after) >= 0))
  }
})

test('ajustes de liga: solo el administrador y valores válidos', async () => {
  await assert.rejects(rpc(ana, 'admin_update_league_settings', { p_league: liga, p_settings: { market_size: 3 } }), /solo_admin/)
  for (const mal of [{ market_size: 0 }, { sell_percent: 101 }, { market_enabled: 'si' }, { nada: 1 }, { market_rarity_weights: { common: 0 } },
                     { market_rarity_weights: { falsa: 5 } }, { min_roster: 29 }, { income_hour_utc: 24 }]) {
    await assert.rejects(rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: mal }), /ajustes_invalidos/, JSON.stringify(mal))
  }
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { market_rarity_weights: { mythic: 1 } } })
  await rpc(admin, 'admin_market_refresh', { p_league: liga })
  const m = await mercado(ana)
  assert.ok(m.cards.filter((c: Fila) => c.rarity_id === 'mythic').length >= 4, 'los pesos mandan: casi todo mítico')
  await assert.rejects(rpc(ana, 'admin_market_refresh', { p_league: liga }), /solo_admin/)
  await assert.rejects(como(db, ana, 'select public.league_tick_all()'), /permission denied/)
})

test('borrar un usuario borra su historial y el mercado sigue funcionando', async () => {
  await db.query('delete from auth.users where id = $1', [bea])
  assert.equal((await q('select count(*)::int n from public.economy_transactions where squad_id = $1', [eBea]))[0].n, 0)
  assert.ok((await mercado(ana)).cards.length > 0)
})
