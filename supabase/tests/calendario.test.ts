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


test('calendario: vacío antes de empezar, con jornadas y partidos después, y solo para miembros', async () => {
  const vacio = await rpc(ana, 'league_calendar', { p_league: liga })
  assert.equal(vacio.matchdays.length, 0)
  await assert.rejects(rpc(await registrar(db, 'cai').then(async (u) => { await db.query("update public.users_profiles set status = 'active' where id = $1", [u]); return u }), 'league_calendar', { p_league: liga }), /no_eres_miembro/)
  await rpc(ana, 'league_start_season', { p_league: liga })
  let c = await rpc(ana, 'league_calendar', { p_league: liga })
  assert.equal(c.matchdays.length, 2); assert.equal(c.hours, 1)
  assert.equal(c.matchdays[0].matches.length, 0)
  await rpc(admin, 'admin_start_matchday', { p_league: liga })
  c = await rpc(bea, 'league_calendar', { p_league: liga })
  assert.ok(c.matchdays[0].matches.length >= 1)
  assert.ok(new Date(c.matchdays[0].ends_at) > new Date(c.matchdays[0].starts_at))
})

test('ficha de carta en la liga: sin estado guardado y con él tras cambiar su nivel', async () => {
  const carta = (await q("select id from public.cards where is_playable and is_active order by id limit 1 offset 700"))[0].id
  assert.equal((await rpc(ana, 'league_card_info', { p_league: liga, p_card: carta })).saved, false)
  await rpc(admin, 'admin_set_card_level', { p_league: liga, p_card: carta, p_level: 7, p_xp: 30 })
  const i = await rpc(ana, 'league_card_info', { p_league: liga, p_card: carta })
  assert.equal(i.saved, true); assert.equal(i.level, 7)
  assert.ok(Array.isArray(i.techniques))
})
