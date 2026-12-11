import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, cris: string, dani: string
let liga: string, codigo: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${typeof args[k] === 'object' && args[k] !== null ? '::jsonb' : ''}`).join(', ')}) as r`,
    claves.map((k) => (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k])))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); cris = await registrar(db, 'cris'); dani = await registrar(db, 'dani')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, cris, dani]])
})

test('un usuario crea una liga con sus ajustes, recibe código y equipo', async () => {
  liga = await rpc(ana, 'create_league', { p_name: 'Liga de Ana', p_squad_name: 'Ana FC',
    p_settings: { initial_budget: 5000000, roster_size: 15, max_players: 3, season_matchdays: 6, auction_minutes: 5, min_per_position: { POR: 1, DEF: 3, MED: 3, DEL: 2 } } })
  const d = await rpc(ana, 'league_detail', { p_league: liga })
  codigo = d.league.invite_code
  assert.match(codigo, /^[A-HJ-NP-Z2-9]{6}$/)
  assert.equal(d.league.is_owner, true); assert.equal(d.league.cfg.max_players, 3); assert.equal(d.league.cfg.season_matchdays, 6)
  assert.equal(d.members.length, 1); assert.equal(d.members[0].cards, 15)
  const [{ budget }] = await q('select budget from public.squads where league_id = $1', [liga])
  assert.equal(Number(budget), 5000000)
})

test('ajustes inválidos se rechazan', async () => {
  for (const s of [{ roster_size: 5 }, { max_players: 1 }, { inventado: 1 }, { market_enabled: 'si' }, { min_per_position: { POR: 30 } },
                   { roster_size: 12, min_per_position: { POR: 5, DEF: 5, MED: 5, DEL: 5 } }, { auction_minutes: 0 }]) {
    await assert.rejects(rpc(ana, 'create_league', { p_name: 'X liga', p_squad_name: 'Eq', p_settings: s }), /ajustes_invalidos/, JSON.stringify(s))
  }
  assert.equal((await q('select count(*)::int n from public.leagues'))[0].n, 1)
})

test('unirse solo con el código; sin código no se puede', async () => {
  await assert.rejects(rpc(bea, 'create_squad', { p_league: liga, p_name: 'Bea FC' }), /necesitas_codigo/)
  await assert.rejects(rpc(bea, 'league_detail', { p_league: liga }), /no_es_tuyo/)
  await assert.rejects(rpc(bea, 'join_league', { p_code: 'ZZZZZZ', p_name: 'Bea FC' }), /codigo_invalido/)
  await rpc(bea, 'join_league', { p_code: ' ' + codigo.toLowerCase() + ' ', p_name: 'Bea FC' })
  await assert.rejects(rpc(bea, 'join_league', { p_code: codigo, p_name: 'Otra' }), /ya_tienes_equipo/)
  const n = await rpc(ana, 'my_notifications', { p_limit: 10 })
  assert.equal(n.rows[0].kind, 'member_joined'); assert.match(n.rows[0].body, /Bea FC/)
  const d = await rpc(bea, 'league_detail', { p_league: liga })
  assert.equal(d.members.length, 2); assert.equal(d.league.is_owner, false)
  assert.equal(d.members.reduce((a: number, m: Fila) => a + m.cards, 0), 30)
  // cada carta tiene un solo dueño en la liga
  assert.equal((await q('select count(*)::int n from (select card_id from public.squad_cards where league_id=$1 group by 1 having count(*)>1) t', [liga]))[0].n, 0)
})

test('liga llena, cerrada y código regenerado', async () => {
  await rpc(cris, 'join_league', { p_code: codigo, p_name: 'Cris FC' })
  await assert.rejects(rpc(dani, 'join_league', { p_code: codigo, p_name: 'Dani FC' }), /liga_llena/)
  await assert.rejects(rpc(bea, 'league_regenerate_code', { p_league: liga }), /solo_creador/)
  const nuevo = await rpc(ana, 'league_regenerate_code', { p_league: liga })
  assert.notEqual(nuevo, codigo)
  await assert.rejects(rpc(dani, 'join_league', { p_code: codigo, p_name: 'Dani FC' }), /codigo_invalido/)
  await rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { max_players: 5 } })
  await rpc(ana, 'league_set_status', { p_league: liga, p_status: 'closed' })
  await assert.rejects(rpc(dani, 'join_league', { p_code: nuevo, p_name: 'Dani FC' }), /liga_no_disponible/)
  await rpc(ana, 'league_set_status', { p_league: liga, p_status: 'open' })
  await rpc(dani, 'join_league', { p_code: nuevo, p_name: 'Dani FC' })
  codigo = nuevo
})

test('solo el creador (o el admin) cambia ajustes; el resto no', async () => {
  await assert.rejects(rpc(bea, 'league_update_settings', { p_league: liga, p_settings: { sell_percent: 10 } }), /solo_creador/)
  await rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { sell_percent: 55 } })
  await rpc(admin, 'league_update_settings', { p_league: liga, p_settings: { sell_percent: 60 } })
  assert.equal((await rpc(ana, 'league_detail', { p_league: liga })).league.cfg.sell_percent, 60)
  await assert.rejects(como(db, bea, "update public.leagues set settings = '{}'", []), /permission denied|./)
})

test('clasificación solo para miembros y con todos los equipos', async () => {
  const st = await rpc(bea, 'league_standings', { p_league: liga })
  assert.equal(st.length, 4); assert.equal(st.filter((x: Fila) => x.is_me).length, 1)
  await assert.rejects(rpc(admin, 'league_standings', { p_league: liga }), /no_eres_miembro/)
})

test('expulsar y salir devuelven las cartas al fondo libre de esa liga', async () => {
  const libres = async () => (await rpc(ana, 'league_detail', { p_league: liga })).cards_free
  const antes = await libres()
  const sq = (await rpc(ana, 'league_detail', { p_league: liga })).members.find((m: Fila) => m.squad_name === 'Dani FC').squad_id
  await assert.rejects(rpc(bea, 'league_kick', { p_league: liga, p_squad: sq }), /solo_creador/)
  await rpc(ana, 'league_kick', { p_league: liga, p_squad: sq })
  assert.equal(await libres(), antes + 15)
  assert.equal((await rpc(dani, 'my_notifications', { p_limit: 5 })).rows[0].kind, 'kicked')
  await rpc(cris, 'league_leave', { p_league: liga })
  assert.equal(await libres(), antes + 30)
  await assert.rejects(rpc(cris, 'league_leave', { p_league: liga }), /no_eres_miembro/)
})

test('mis ligas, límite de ligas y borrar liga con todo lo suyo', async () => {
  const mias = await rpc(bea, 'open_leagues')
  assert.equal(mias.length, 1)
  assert.equal((await rpc(dani, 'open_leagues')).length, 0)
  for (let i = 0; i < 5; i++) await rpc(dani, 'create_league', { p_name: 'Liga ' + i, p_settings: {}, p_squad_name: 'Dani ' + i })
  await assert.rejects(rpc(dani, 'create_league', { p_name: 'Liga 6', p_settings: {}, p_squad_name: 'Dani 6' }), /demasiadas_ligas/)
  await assert.rejects(rpc(bea, 'league_delete', { p_league: liga }), /solo_creador/)
  await rpc(ana, 'league_delete', { p_league: liga })
  for (const t of ['squads', 'squad_cards', 'market_listings', 'economy_transactions'])
    assert.equal((await q(`select count(*)::int n from public.${t} where league_id = $1`, [liga]))[0].n, 0, t)
})
