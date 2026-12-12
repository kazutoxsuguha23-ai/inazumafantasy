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
  const tipo = (v: unknown) => (Array.isArray(v) ? '::text[]' : typeof v === 'object' && v !== null ? '::jsonb' : '')
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${tipo(args[k])}`).join(', ')}) as r`,
    claves.map((k) => (typeof args[k] === 'object' && args[k] !== null && !Array.isArray(args[k]) ? JSON.stringify(args[k]) : args[k])))
  return filas[0].r
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows
const ESTADISTICAS = { power: 95, control: 95, technique: 95, pressure: 95, physical: 95, agility: 95, intelligence: 95 }

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea]])
  liga = await rpc(ana, 'create_league', { p_name: 'Liga Admin', p_squad_name: 'Ana FC', p_settings: { season_matchdays: 2, matchday_hours: 1 } })
  const cod = (await rpc(ana, 'league_detail', { p_league: liga })).league.invite_code
  await rpc(bea, 'join_league', { p_code: cod, p_name: 'Bea FC' })
  eAna = (await q("select id from public.squads where name = 'Ana FC'"))[0].id; eBea = (await q("select id from public.squads where name = 'Bea FC'"))[0].id
})

test('todas las funciones de administración rechazan a los usuarios normales', async () => {
  const llamadas: [string, Record<string, unknown>][] = [
    ['admin_stats', {}], ['admin_leagues', {}], ['admin_audit', {}], ['admin_delete_league', { p_league: liga }], ['admin_reset_season', { p_league: liga }],
    ['admin_adjust_budget', { p_squad: eAna, p_amount: 1000 }], ['admin_set_card_level', { p_league: liga, p_card: 1, p_level: 5 }],
    ['admin_create_team', { p_name: 'Los Nuevos' }], ['admin_set_team_member', { p_team: 'x', p_card: 1, p_member: true }],
    ['admin_set_learnset', { p_card: 1, p_techniques: [] }], ['admin_update_technique', { p_id: 'x', p_price: 5 }],
    ['admin_create_card', { p_name: 'Nuevo', p_position: 'DEL', p_element: 'fire', p_game: 'IE', p_team: null, p_image: null, p_stats: ESTADISTICAS }],
  ]
  for (const [fn, args] of llamadas) await assert.rejects(rpc(ana, fn, args), /solo_admin/, fn)
})

test('crear equipo y carta (versión nueva de un personaje) y que entren al juego', async () => {
  const equipo = await rpc(admin, 'admin_create_team', { p_name: 'Raimon 2', p_image: null })
  await assert.rejects(rpc(admin, 'admin_create_team', { p_name: 'raimon 2' }), /equipo_ya_existe/)
  const base = (await q("select id, character_id, name from public.cards where is_playable and is_active order by id limit 1"))[0]
  const tecs = (await q('select id from public.techniques where is_learnable limit 3')).map((t) => t.id)
  await assert.rejects(rpc(admin, 'admin_create_card', { p_name: 'Xxx', p_position: 'ARQ', p_element: 'fire', p_game: 'IE', p_team: equipo, p_image: null, p_stats: ESTADISTICAS }), /datos_invalidos/)
  await assert.rejects(rpc(admin, 'admin_create_card', { p_name: 'Eq', p_position: 'DEL', p_element: 'fire', p_game: 'IE', p_team: equipo, p_image: null, p_stats: { ...ESTADISTICAS, power: 0 } }), /datos_invalidos/)
  const id = await rpc(admin, 'admin_create_card', { p_name: base.name + ' (Raimon 2)', p_position: 'DEL', p_element: 'fire', p_game: 'IE2', p_team: equipo,
    p_image: 'https://ejemplo.invalid/a.png', p_stats: ESTADISTICAS, p_like_card: base.id, p_learn: tecs, p_rarity: 'rare', p_value: 12345678 })
  const c = (await q('select * from public.cards where id = $1', [id]))[0]
  assert.equal(c.source, 'manual'); assert.equal(c.character_id, base.character_id); assert.equal(c.rarity_id, 'rare'); assert.equal(Number(c.value), 12345678)
  assert.equal((await q('select total from public.card_statistics where card_id = $1', [id]))[0].total, 665)
  assert.equal((await q('select count(*)::int n from public.card_learnsets where card_id = $1', [id]))[0].n, 3)
  assert.equal((await q('select count(*)::int n from public.official_team_cards where card_id = $1 and team_id = $2', [id, equipo]))[0].n, 1)
  // el equipo manual tiene 1 carta: no es jugable aún; con 11 sí
  assert.equal((await q('select is_ready from public.official_teams where id = $1', [equipo]))[0].is_ready, false)
  // la carta aparece como libre en la liga
  const libresAntes = (await rpc(ana, 'league_detail', { p_league: liga })).cards_free
  assert.ok(libresAntes > 0)
  assert.equal((await q('select count(*)::int n from public.cards where id = $1 and is_playable and is_active', [id]))[0].n, 1)
  await rpc(admin, 'admin_set_team_member', { p_team: equipo, p_card: id, p_member: false })
  assert.equal((await q('select count(*)::int n from public.official_team_cards where card_id = $1 and team_id = $2', [id, equipo]))[0].n, 0)
  assert.equal((await q("select count(*)::int n from public.official_team_cards where card_id = $1 and team_id = 'restos'", [id]))[0].n, 1, 'sin equipo jugable, va a Restos')
  await rpc(admin, 'admin_set_learnset', { p_card: id, p_techniques: [tecs[0]] })
  assert.equal((await q('select count(*)::int n from public.card_learnsets where card_id = $1', [id]))[0].n, 1)
  await assert.rejects(rpc(admin, 'admin_set_learnset', { p_card: id, p_techniques: ['no-existe'] }), /tecnica_no_existe/)
  await rpc(admin, 'admin_update_technique', { p_id: tecs[0], p_price: 777000 })
  assert.equal(Number((await q('select price from public.techniques where id = $1', [tecs[0]]))[0].price), 777000)
})

test('ajustar dinero respeta el libro de cuentas y el saldo no puede quedar negativo', async () => {
  const antes = Number((await q('select budget from public.squads where id = $1', [eAna]))[0].budget)
  await rpc(admin, 'admin_adjust_budget', { p_squad: eAna, p_amount: 500000, p_note: 'premio' })
  assert.equal(Number((await q('select budget from public.squads where id = $1', [eAna]))[0].budget), antes + 500000)
  await assert.rejects(rpc(admin, 'admin_adjust_budget', { p_squad: eAna, p_amount: -999999999 }), /./)
  await assert.rejects(rpc(admin, 'admin_adjust_budget', { p_squad: eAna, p_amount: 0 }), /importe_invalido/)
  assert.equal((await q('select count(*)::int n from public.squads s where budget <> (select coalesce(sum(amount),0) from public.economy_transactions e where e.squad_id = s.id)'))[0].n, 0)
})

test('nivel de una carta con dueño y de una libre (queda guardada en la liga)', async () => {
  const propia = (await q('select card_id from public.squad_cards where squad_id = $1 limit 1', [eAna]))[0].card_id
  await rpc(admin, 'admin_set_card_level', { p_league: liga, p_card: propia, p_level: 30, p_xp: 50 })
  assert.equal((await q('select level, xp from public.squad_cards where squad_id = $1 and card_id = $2', [eAna, propia]))[0].level, 30)
  const libre = (await q(`select c.id from public.cards c where c.is_playable and c.is_active and c.in_ready_team
     and not exists (select 1 from public.squad_cards sc where sc.league_id = $1 and sc.card_id = c.id) limit 1`, [liga]))[0].id
  await rpc(admin, 'admin_set_card_level', { p_league: liga, p_card: libre, p_level: 60 })
  assert.equal((await q('select level from public.league_card_state where league_id = $1 and card_id = $2', [liga, libre]))[0].level, 60)
  await assert.rejects(rpc(admin, 'admin_set_card_level', { p_league: liga, p_card: libre, p_level: 120 }), /importe_invalido/)
})

test('los titulares que juegan ganan experiencia y suben de nivel; reiniciar la temporada limpia partidos y puntos', async () => {
  await rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { scoring: { xp_per_match: 50 } } })
  await rpc(ana, 'league_start_season', { p_league: liga })
  await rpc(admin, 'admin_start_matchday', { p_league: liga }); await rpc(admin, 'admin_finish_matchday', { p_league: liga })
  const fp = await q('select squad_id, card_id from public.fantasy_points where league_id = $1', [liga])
  assert.ok(fp.length > 0)
  for (const f of fp) {
    const sc = (await q('select level, xp, matches_played from public.squad_cards where squad_id = $1 and card_id = $2', [f.squad_id, f.card_id]))[0]
    assert.equal(sc.matches_played, 1); assert.ok(sc.xp >= 50); assert.equal(sc.level, Math.min(99, 1 + Math.floor(sc.xp / 100)))
  }
  const listado = await rpc(admin, 'admin_leagues')
  const l = listado.find((x: Fila) => x.id === liga)
  assert.equal(l.members.length, 2); assert.equal(l.matchdays_played, 1); assert.equal(l.season_status, 'running')
  await rpc(admin, 'admin_reset_season', { p_league: liga })
  assert.equal((await q('select count(*)::int n from public.matches where league_id = $1', [liga]))[0].n, 0)
  assert.equal((await q('select count(*)::int n from public.fantasy_points where league_id = $1', [liga]))[0].n, 0)
  assert.equal((await q('select season_status s from public.leagues where id = $1', [liga]))[0].s, 'not_started')
  assert.equal((await q('select coalesce(sum(fantasy_points + matches_played),0)::int n from public.squad_cards where league_id = $1', [liga]))[0].n, 0)
  await rpc(ana, 'league_start_season', { p_league: liga })   // se puede volver a empezar
})

test('Partidos en directo: los miembros pueden leer matches y matchdays de su liga y nadie más', async () => {
  const mios = await como<Fila>(db, bea, 'select count(*)::int n from public.matchdays where league_id = $1', [liga])
  assert.ok(mios[0].n > 0)
  const fuera = await registrar(db, 'fuera'); await db.query("update public.users_profiles set status='active' where id=$1", [fuera])
  assert.equal((await como<Fila>(db, fuera, 'select count(*)::int n from public.matchdays where league_id = $1', [liga]))[0].n, 0)
  assert.equal((await como<Fila>(db, fuera, 'select count(*)::int n from public.matches where league_id = $1', [liga]))[0].n, 0)
})

test('auditoría: lista filtrable y paginada con todas las acciones; borrar liga la elimina con todo', async () => {
  const a = await rpc(admin, 'admin_audit', { p_limit: 5 })
  assert.ok(a.total >= 6); assert.equal(a.rows.length, 5); assert.ok(a.rows[0].admin)
  for (const x of ['team_create', 'card_create', 'budget_adjust', 'card_level', 'season_reset', 'matchday_start']) assert.ok(a.actions.includes(x), x)
  const f = await rpc(admin, 'admin_audit', { p_action: 'budget_adjust' })
  assert.ok(f.rows.every((r: Fila) => r.action === 'budget_adjust'))
  assert.equal((await rpc(admin, 'admin_stats')).leagues >= 1, true)
  await rpc(admin, 'admin_delete_league', { p_league: liga })
  for (const t of ['squads', 'squad_cards', 'matchdays', 'league_card_state'])
    assert.equal((await q(`select count(*)::int n from public.${t} where league_id = $1`, [liga]))[0].n, 0, t)
  assert.ok((await rpc(admin, 'admin_audit', { p_action: 'league_delete' })).total >= 1)
})
