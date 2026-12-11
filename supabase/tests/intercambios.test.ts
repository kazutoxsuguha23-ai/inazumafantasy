import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, cris: string
let liga: string, eAna: string, eBea: string, eCris: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const tipo = (v: unknown) => (Array.isArray(v) ? '::integer[]' : '')
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${tipo(args[k])}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows
const cartas = async (sq: string) => (await q('select card_id from public.squad_cards where squad_id = $1 order by acquired_at, card_id', [sq])).map((r) => r.card_id as number)
const dinero = async (sq: string) => Number((await q('select budget from public.squads where id = $1', [sq]))[0].budget)

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); cris = await registrar(db, 'cris')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, cris]])
  liga = await rpc(admin, 'admin_create_league', { p_name: 'Liga Trueque' })
  eAna = await rpc(ana, 'create_squad', { p_league: liga, p_name: 'Ana FC' })
  eBea = await rpc(bea, 'create_squad', { p_league: liga, p_name: 'Bea FC' })
  eCris = await rpc(cris, 'create_squad', { p_league: liga, p_name: 'Cris FC' })
})

test('proponer: validaciones de cartas, dinero y destinatario', async () => {
  const a = await cartas(eAna), b = await cartas(eBea)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eAna, p_give: [a[0]], p_get: [], p_cash: 0 }), /intercambio_invalido/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [], p_get: [], p_cash: 0 }), /intercambio_invalido/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [b[0]], p_get: [], p_cash: 0 }), /carta_no_es_tuya/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [a[1]], p_cash: 0 }), /carta_no_disponible/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [b[0]], p_cash: 999999999999 }), /intercambio_invalido|saldo_insuficiente/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [b[0]], p_cash: 900000000 }), /saldo_insuficiente/)
  await assert.rejects(rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [b[0]], p_cash: -900000000 }), /rival_sin_saldo/)
  const fuera = await registrar(db, 'fuera'); await db.query("update public.users_profiles set status='active' where id=$1", [fuera])
  await assert.rejects(rpc(fuera, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [b[0]], p_cash: 0 }), /no_eres_miembro/)
})

test('aceptar: las cartas cambian de dueño con su nivel y técnicas, el dinero se mueve y todo cuadra', async () => {
  const a = await cartas(eAna), b = await cartas(eBea)
  const tecnicas = (await q('select count(*)::int n from public.squad_card_techniques t join public.squad_cards sc on sc.id = t.squad_card_id where sc.squad_id = $1 and sc.card_id = $2', [eAna, a[0]]))[0].n
  const id = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[0]], p_get: [b[0]], p_cash: 100000, p_message: 'trato' })
  const n = await rpc(bea, 'my_notifications', { p_limit: 5 })
  assert.equal(n.rows[0].kind, 'trade_proposed'); assert.equal(n.rows[0].link, `/liga/${liga}/intercambios`)
  await assert.rejects(rpc(ana, 'respond_trade', { p_trade: id, p_accept: true }), /no_es_tuyo/)
  await assert.rejects(rpc(cris, 'respond_trade', { p_trade: id, p_accept: true }), /no_es_tuyo/)
  const antesA = await dinero(eAna), antesB = await dinero(eBea)
  assert.deepEqual(await rpc(bea, 'respond_trade', { p_trade: id, p_accept: true }), { status: 'accepted' })
  assert.ok((await cartas(eAna)).includes(b[0]) && !(await cartas(eAna)).includes(a[0]))
  assert.ok((await cartas(eBea)).includes(a[0]) && !(await cartas(eBea)).includes(b[0]))
  assert.equal((await cartas(eAna)).length, 18); assert.equal((await cartas(eBea)).length, 18)
  assert.equal(await dinero(eAna), antesA - 100000); assert.equal(await dinero(eBea), antesB + 100000)
  assert.equal((await q('select count(*)::int n from public.squad_card_techniques t join public.squad_cards sc on sc.id = t.squad_card_id where sc.squad_id = $1 and sc.card_id = $2', [eBea, a[0]]))[0].n, tecnicas)
  // alineaciones completas y sin cartas de otro equipo; el libro de cuentas sigue cuadrando
  for (const s of [eAna, eBea]) {
    assert.equal((await q('select count(*)::int n from public.squad_lineup where squad_id = $1', [s]))[0].n, 11)
    assert.equal((await q('select count(*)::int n from public.squad_lineup l join public.squad_cards sc on sc.id = l.squad_card_id where l.squad_id = $1 and sc.squad_id <> $1', [s]))[0].n, 0)
  }
  assert.equal((await q('select count(*)::int n from public.squads s where budget <> (select coalesce(sum(amount),0) from public.economy_transactions e where e.squad_id = s.id)'))[0].n, 0)
  assert.equal((await rpc(ana, 'my_notifications', { p_limit: 5 })).rows[0].kind, 'trade_accepted')
  assert.deepEqual(await rpc(bea, 'respond_trade', { p_trade: id, p_accept: true }), { ended: true, status: 'accepted' })
  const hist = await rpc(ana, 'league_trades', { p_league: liga })
  assert.equal(hist[0].status, 'accepted'); assert.equal(hist[0].direction, 'out'); assert.equal(hist[0].give.length, 1)
})

test('rechazar y retirar; propuestas que usaban cartas movidas se anulan', async () => {
  const a = await cartas(eAna), b = await cartas(eBea), c = await cartas(eCris)
  const t1 = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[1]], p_get: [], p_cash: 5000 })
  assert.deepEqual(await rpc(bea, 'respond_trade', { p_trade: t1, p_accept: false }), { status: 'rejected' })
  assert.equal((await rpc(ana, 'my_notifications', { p_limit: 3 })).rows[0].kind, 'trade_rejected')
  const t2 = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[2]], p_get: [b[2]], p_cash: 0 })
  assert.deepEqual(await rpc(ana, 'cancel_trade', { p_trade: t2 }), { status: 'cancelled' })
  await assert.rejects(rpc(bea, 'cancel_trade', { p_trade: t2 }), /no_es_tuyo/)
  // dos propuestas por la misma carta de Ana: al aceptar una, la otra se anula
  const x = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[3]], p_get: [b[3]], p_cash: 0 })
  const y = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eCris, p_give: [a[3]], p_get: [c[3]], p_cash: 0 })
  await rpc(bea, 'respond_trade', { p_trade: x, p_accept: true })
  assert.deepEqual(await rpc(cris, 'respond_trade', { p_trade: y, p_accept: true }), { ended: true, status: 'cancelled' })
})

test('límites de plantilla y saldo al aceptar; caducidad', async () => {
  const a = await cartas(eAna), b = await cartas(eBea)
  await rpc(admin, 'admin_update_league_settings', { p_league: liga, p_settings: { min_roster: 18, roster_size: 18 } })
  const t = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[4]], p_get: [], p_cash: 0 })
  await assert.rejects(rpc(bea, 'respond_trade', { p_trade: t, p_accept: true }), /plantilla_llena|plantilla_minima/)   // Ana se quedaría con 17 (< mínimo 18)
  assert.equal((await q('select status from public.trades where id = $1', [t]))[0].status, 'pending')
  await rpc(ana, 'cancel_trade', { p_trade: t })
  const t2 = await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eBea, p_give: [a[4]], p_get: [b[4]], p_cash: 1000 })
  await db.query('update public.squads set budget = budget where id = $1', [eAna])
  await db.query("update public.trades set expires_at = now() - interval '1 second' where id = $1", [t2])
  assert.deepEqual(await rpc(bea, 'respond_trade', { p_trade: t2, p_accept: true }), { ended: true, status: 'expired' })
  assert.equal((await rpc(ana, 'league_trades', { p_league: liga })).find((x: Fila) => x.id === t2).status, 'expired')
})

test('ver cartas de otro equipo solo siendo de la liga; borrar usuario borra sus propuestas', async () => {
  assert.ok((await rpc(ana, 'league_roster', { p_league: liga, p_squad: eBea })).length >= 11)
  const fuera = (await q("select id from auth.users where email like 'fuera@%'"))[0].id
  await assert.rejects(rpc(fuera, 'league_roster', { p_league: liga, p_squad: eBea }), /no_eres_miembro/)
  await assert.rejects(como(db, ana, 'insert into public.trades (league_id, from_squad, to_squad) values ($1,$2,$3)', [liga, eAna, eBea]), /./)
  const a = await cartas(eAna), c = await cartas(eCris)
  await rpc(ana, 'propose_trade', { p_league: liga, p_to_squad: eCris, p_give: [a[5]], p_get: [c[5]], p_cash: 0 })
  await db.query('delete from auth.users where id = $1', [ana])
  assert.equal((await q('select count(*)::int n from public.trades where from_squad = $1 or to_squad = $1', [eAna]))[0].n, 0)
  assert.equal((await q('select count(*)::int n from public.trade_cards tc where not exists (select 1 from public.trades t where t.id = tc.trade_id)'))[0].n, 0)
})
