import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, cris: string
let liga: string, eAna: string, eBea: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${typeof args[k] === 'object' && args[k] !== null ? '::jsonb' : ''}`).join(', ')}) as r`,
    claves.map((k) => (typeof args[k] === 'object' && args[k] !== null ? JSON.stringify(args[k]) : args[k])))
  return filas[0].r
}
// Solo el administrador fuerza la simulación: abre la jornada y juega todos sus partidos pendientes.
const jugar = async (l: string) => {
  const n = await rpc(admin, 'admin_start_matchday', { p_league: l })
  await rpc(admin, 'admin_finish_matchday', { p_league: l })
  return n as number
}
const q = async (sql: string, p: unknown[] = []) => (await db.query<Fila>(sql, p)).rows

before(async () => {
  db = await crearBase(); await cargarCatalogo(db); await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); cris = await registrar(db, 'cris')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea, cris]])
  liga = await rpc(ana, 'create_league', { p_name: 'Liga Partidos', p_squad_name: 'Ana FC', p_settings: { season_matchdays: 3, matchday_hours: 1 } })
  const cod = (await rpc(ana, 'league_detail', { p_league: liga })).league.invite_code
  eAna = (await q('select id from public.squads where league_id = $1', [liga]))[0].id
  await rpc(bea, 'join_league', { p_code: cod, p_name: 'Bea FC' })
  eBea = (await q("select id from public.squads where name = 'Bea FC'"))[0].id
})

test('empezar la temporada: solo el creador, con 2 equipos, crea el calendario y cierra las inscripciones', async () => {
  const solo = await rpc(cris, 'create_league', { p_name: 'Sola', p_squad_name: 'Cris FC', p_settings: {} })
  await assert.rejects(rpc(cris, 'league_start_season', { p_league: solo }), /faltan_equipos/)
  await assert.rejects(rpc(bea, 'league_start_season', { p_league: liga }), /solo_creador/)
  await assert.rejects(rpc(admin, 'admin_start_matchday', { p_league: liga }), /sin_jornadas/)
  await assert.rejects(rpc(ana, 'admin_start_matchday', { p_league: liga }), /solo_admin/)
  await rpc(ana, 'league_start_season', { p_league: liga })
  await assert.rejects(rpc(ana, 'league_start_season', { p_league: liga }), /temporada_empezada/)
  const cod = (await rpc(ana, 'league_detail', { p_league: liga })).league.invite_code
  await assert.rejects(rpc(cris, 'join_league', { p_code: cod, p_name: 'Tarde FC' }), /temporada_empezada/)
  const md = await rpc(bea, 'league_matchdays', { p_league: liga })
  assert.equal(md.season_status, 'running'); assert.equal(md.matchdays.length, 3)
  assert.ok(md.matchdays.every((d: Fila) => d.status === 'scheduled'))
  assert.equal((await rpc(bea, 'my_notifications', { p_limit: 5 })).rows.some((n: Fila) => n.kind === 'season_started'), true)
})

test('una jornada genera partidos coherentes: 22 jugadores sin repetir personaje, eventos y goles cuadrados', async () => {
  assert.equal(await jugar(liga), 1)
  const partidos = await q('select * from public.matches where league_id = $1', [liga])
  assert.ok(partidos.length >= 1)
  for (const m of partidos) {
    const pl = await q('select mp.*, c.character_id from public.match_players mp join public.cards c on c.id = mp.card_id where match_id = $1', [m.id])
    assert.equal(pl.length, 22)
    assert.equal(new Set(pl.map((p) => p.character_id)).size, 22, 'sin personajes repetidos')
    assert.equal(pl.filter((p) => p.side === 'home').length, 11)
    assert.equal(pl.filter((p) => p.side === 'home' && p.position === 'POR').length, 1)
    const ev = await q('select * from public.match_events where match_id = $1 order by seq', [m.id])
    assert.equal(ev[0].type, 'kickoff'); assert.equal(ev.at(-1)!.type, 'fulltime')
    assert.deepEqual(ev.map((e) => e.minute), [...ev.map((e) => e.minute)].sort((a, b) => a - b))
    const gol = (lado: string) => ev.filter((e) => e.type === 'goal' && e.side === lado).length
    assert.equal(gol('home'), m.home_goals); assert.equal(gol('away'), m.away_goals)
    assert.equal(pl.filter((p) => p.side === 'home').reduce((a, p) => a + p.goals, 0), m.home_goals)
    assert.ok(pl.filter((p) => p.side === 'home').every((p) => p.conceded === m.away_goals))
    assert.equal(ev.filter((e) => e.type === 'goal').every((e) => pl.find((p) => p.card_id === e.card_id)?.side === e.side), true)
  }
})

test('solo puntúan los titulares de cada dueño, con desglose que suma, sin duplicados', async () => {
  const filas = await q('select * from public.fantasy_points')
  const titulares = await q(`select sq.id as squad_id, sc.card_id from public.squad_lineup lu join public.squad_cards sc on sc.id = lu.squad_card_id join public.squads sq on sq.id = sc.squad_id where sq.league_id = $1`, [liga])
  const jugaron = await q('select mp.card_id from public.match_players mp join public.matches m on m.id = mp.match_id where m.league_id = $1', [liga])
  const esperados = titulares.filter((t) => jugaron.some((j) => j.card_id === t.card_id)).length
  assert.equal(filas.length, esperados)
  for (const f of filas) {
    assert.ok(titulares.some((t) => t.squad_id === f.squad_id && t.card_id === f.card_id))
    const suma = Object.values(f.breakdown as Record<string, number>).reduce((a, b) => a + Number(b), 0)
    assert.ok(Math.abs(suma - Number(f.points)) < 1e-9)
  }
  // un suplente que juega no puntúa
  const bancos = await q(`select sc.card_id, sc.squad_id from public.squad_cards sc where sc.league_id = $1 and not exists (select 1 from public.squad_lineup l where l.squad_card_id = sc.id)`, [liga])
  assert.equal(filas.filter((f) => bancos.some((b) => b.squad_id === f.squad_id && b.card_id === f.card_id)).length, 0)
  // acumulados del jugador
  const tot = Number((await q('select coalesce(sum(round(points)),0) s from public.fantasy_points'))[0].s)
  assert.equal(Number((await q('select coalesce(sum(fantasy_points),0) s from public.squad_cards where league_id = $1', [liga]))[0].s), tot)
  // volver a ejecutar no duplica
  await q('select public.league_tick_all()')
  assert.equal((await q('select count(*)::int n from public.fantasy_points'))[0].n, filas.length)
})

test('fuera de posición resta puntos y la puntuación es configurable', async () => {
  await rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { out_of_position_penalty: 7, scoring: { appearance: 5, goal_del: 9 } } })
  await assert.rejects(rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { scoring: { inventado: 1 } } }), /ajustes_invalidos/)
  await assert.rejects(rpc(ana, 'league_update_settings', { p_league: liga, p_settings: { scoring: { goal_del: 500 } } }), /ajustes_invalidos/)
  // colocamos un delantero titular en la portería de Ana
  const sc = await q(`select sc.id, c.position from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = $1 and c.position = 'DEL' order by sc.id limit 1`, [eAna])
  const lineup = (await q('select slot, squad_card_id from public.squad_lineup where squad_id = $1 order by slot', [eAna]))
  const arr: (string | null)[] = Array(11).fill(null); for (const l of lineup) arr[l.slot - 1] = l.squad_card_id
  const ya = arr.indexOf(sc[0].id); if (ya >= 0) arr[ya] = null; arr[0] = sc[0].id
  await db.query('select set_config($1, $2, false)', ['request.jwt.sub', ana])
  await como(db, ana, 'select public.set_lineup($1, $2::uuid[])', [eAna, arr])
  await jugar(liga)
  const mal = await q(`select * from public.fantasy_points where squad_id = $1 and slot_position <> (select position from public.cards where id = card_id) and matchday_id = (select id from public.matchdays where league_id = $2 and number = 2)`, [eAna, liga])
  for (const f of mal) assert.equal(Number(f.breakdown.out_of_position), -7)
  const todas = await q(`select breakdown->>'appearance' a from public.fantasy_points where matchday_id = (select id from public.matchdays where league_id = $1 and number = 2)`, [liga])
  assert.ok(todas.every((f) => Number(f.a) === 5))
})

test('detalle de jornada y partido, clasificación real y fin de temporada con aviso', async () => {
  const det = await rpc(bea, 'matchday_detail', { p_league: liga, p_number: 1 })
  assert.ok(det.matches.length >= 1); assert.equal(det.scores.length, 2)
  await assert.rejects(rpc(bea, 'matchday_detail', { p_league: liga, p_number: 3 }), /jornada_no_jugada/)
  const m = await rpc(bea, 'match_detail', { p_match: det.matches[0].id })
  assert.equal(m.players.length, 22); assert.ok(m.events.length > 10)
  await assert.rejects(rpc(cris, 'match_detail', { p_match: det.matches[0].id }), /no_eres_miembro/)
  await jugar(liga)
  assert.equal((await rpc(ana, 'league_matchdays', { p_league: liga })).season_status, 'finished')
  await assert.rejects(rpc(admin, 'admin_start_matchday', { p_league: liga }), /sin_jornadas/)
  const st = await rpc(ana, 'league_standings', { p_league: liga })
  const total = await q('select squad_id, sum(points) p from public.fantasy_points group by 1')
  for (const s of st) assert.ok(Math.abs(Number(s.points) - Number(total.find((t) => t.squad_id === s.squad_id)?.p ?? 0)) < 1e-9)
  assert.ok(st[0].points >= st[1].points)
  assert.equal((await rpc(bea, 'my_notifications', { p_limit: 20 })).rows.some((n: Fila) => n.kind === 'season_finished'), true)
})

test('el calendario se juega solo al vencer la hora (flujo programado) y borrar un usuario limpia sus puntos', async () => {
  const l2 = await rpc(admin, 'create_league', { p_name: 'Reloj', p_squad_name: 'Jefe FC', p_settings: { season_matchdays: 2, matchday_hours: 1 } })
  const cod = (await rpc(admin, 'league_detail', { p_league: l2 })).league.invite_code
  await rpc(cris, 'join_league', { p_code: cod, p_name: 'Cris FC' })
  await rpc(admin, 'league_start_season', { p_league: l2 })
  await q('select public.league_tick_all()')
  assert.equal((await q("select count(*)::int n from public.matchdays where league_id = $1 and status = 'played'", [l2]))[0].n, 0)
  await db.query("update public.matchdays set scheduled_at = now() - interval '5 hours' where league_id = $1", [l2])
  await q('select public.league_tick_all()')
  assert.equal((await q("select count(*)::int n from public.matchdays where league_id = $1 and status = 'played'", [l2]))[0].n, 2)
  await db.query('delete from auth.users where id = $1', [bea])
  assert.equal((await q('select count(*)::int n from public.fantasy_points where squad_id = $1', [eBea]))[0].n, 0)
  await db.query('delete from public.leagues where id = $1', [liga])
  assert.equal((await q('select count(*)::int n from public.matches where league_id = $1', [liga]))[0].n, 0)
})

test('las técnicas equipadas se copian al partido y solo se usan las que tiene el jugador', async () => {
  const l3 = await rpc(admin, 'create_league', { p_name: 'Tecnicas', p_squad_name: 'Jefe FC', p_settings: { season_matchdays: 3, matchday_hours: 1 } })
  const cod = (await rpc(admin, 'league_detail', { p_league: l3 })).league.invite_code
  await rpc(cris, 'join_league', { p_code: cod, p_name: 'Cris T' })
  await rpc(admin, 'league_start_season', { p_league: l3 })
  for (let i = 0; i < 3; i++) await jugar(l3)
  const jug = await q(`select mp.match_id, mp.card_id, mp.techs,
      coalesce((select jsonb_agg(t.name order by t.name) from public.squad_cards sc join public.squad_card_techniques s on s.squad_card_id = sc.id join public.techniques t on t.id = s.technique_id
                 where sc.league_id = $1 and sc.card_id = mp.card_id), '[]'::jsonb) as equipadas
    from public.match_players mp join public.matches m on m.id = mp.match_id where m.league_id = $1`, [l3])
  assert.ok(jug.some((j) => j.techs.length > 0), 'algún jugador con técnicas debería haber jugado')
  for (const j of jug.filter((x) => x.equipadas.length > 0)) assert.deepEqual(j.techs.map((t: Fila) => t.name).sort(), j.equipadas)
  const ev = await q(`select e.technique, e.card_id, e.match_id from public.match_events e join public.matches m on m.id = e.match_id where m.league_id = $1 and e.technique is not null`, [l3])
  for (const e of ev) assert.ok(jug.find((j) => j.match_id === e.match_id && j.card_id === e.card_id)!.techs.some((t: Fila) => t.name === e.technique))
  const texto = await q(`select e.text, e.technique from public.match_events e join public.matches m on m.id = e.match_id where m.league_id = $1 and e.technique is not null limit 1`, [l3])
  if (texto.length) assert.ok(texto[0].text.includes(texto[0].technique))
  const det = await rpc(admin, 'match_detail', { p_match: jug[0].match_id })
  assert.ok(det.events.every((e: Fila) => 'technique' in e))
})

test('rivales sin dueño: técnicas aleatorias de su repertorio (1 a 4) y distintas en cada partido', async () => {
  const l4 = await rpc(admin, 'create_league', { p_name: 'Aleatorias', p_squad_name: 'Jefe A', p_settings: { season_matchdays: 6, matchday_hours: 1 } })
  const cod = (await rpc(admin, 'league_detail', { p_league: l4 })).league.invite_code
  await rpc(cris, 'join_league', { p_code: cod, p_name: 'Cris A' })
  await rpc(admin, 'league_start_season', { p_league: l4 })
  for (let i = 0; i < 4; i++) await jugar(l4)
  const sinDueno = await q(`select mp.card_id, mp.techs from public.match_players mp join public.matches m on m.id = mp.match_id
     where m.league_id = $1 and not exists (select 1 from public.squad_cards sc where sc.league_id = $1 and sc.card_id = mp.card_id)`, [l4])
  assert.ok(sinDueno.length > 100)
  assert.ok(sinDueno.every((j) => j.techs.length <= 4))
  const aprendibles = await q('select card_id, technique_id from public.card_learnsets')
  const conTec = sinDueno.filter((j) => j.techs.length > 0)
  assert.ok(conTec.length > sinDueno.length * 0.5, 'la mayoría tiene técnicas')
  const nombres = new Map((await q('select id, name from public.techniques')).map((t) => [t.name, t.id]))
  for (const j of conTec) for (const t of j.techs) assert.ok(aprendibles.some((a) => a.card_id === j.card_id && a.technique_id === nombres.get(t.name)), 'solo técnicas que puede aprender')
  assert.ok(new Set(sinDueno.map((j) => j.techs.length)).size >= 3, 'cantidades distintas (0-4)')
})

test('los partidos se reparten durante la jornada y solo se ven cuando se han jugado', async () => {
  const l5 = await rpc(admin, 'create_league', { p_name: 'Reparto', p_squad_name: 'Jefe R', p_settings: { season_matchdays: 2, matchday_hours: 10 } })
  const cod = (await rpc(admin, 'league_detail', { p_league: l5 })).league.invite_code
  await rpc(cris, 'join_league', { p_code: cod, p_name: 'Cris R' })
  await rpc(admin, 'league_start_season', { p_league: l5 })
  await assert.rejects(rpc(cris, 'admin_finish_matchday', { p_league: l5 }), /solo_admin/)
  await rpc(admin, 'admin_start_matchday', { p_league: l5 })
  await assert.rejects(rpc(admin, 'admin_start_matchday', { p_league: l5 }), /jornada_en_curso/)
  const ms = await q(`select id, scheduled_at, status from public.matches where league_id = $1 order by scheduled_at`, [l5])
  assert.ok(ms.length >= 2 && ms.every((m) => m.status === 'scheduled'))
  const span = (new Date(ms.at(-1)!.scheduled_at).getTime() - new Date(ms[0].scheduled_at).getTime()) / 3600000
  assert.ok(span > 0 && span <= 9.01, 'repartidos dentro de la ventana de la jornada')
  assert.equal((await q('select count(*)::int n from public.match_players where match_id = $1', [ms[0].id]))[0].n, 0, 'los once se sortean al jugarse')
  const vis = await rpc(cris, 'league_matchdays', { p_league: l5 })
  assert.equal(vis.matchdays[0].status, 'running'); assert.equal(vis.matchdays[0].matches_played, 0)
  await assert.rejects(rpc(cris, 'match_detail', { p_match: ms[0].id }), /partido_no_jugado/)
  assert.equal((await rpc(cris, 'matchday_detail', { p_league: l5, p_number: 1 })).matches[0].status, 'scheduled')
  // al vencer la hora de un partido se juega solo, y solo ese
  await db.query("update public.matches set scheduled_at = now() - interval '1 minute' where id = $1", [ms[0].id])
  await q('select public.league_tick_all()')
  const est = await q(`select status from public.matches where league_id = $1 order by scheduled_at`, [l5])
  assert.equal(est.filter((e) => e.status === 'played').length >= 1, true)
  assert.ok(est.some((e) => e.status === 'scheduled') || ms.length === 1)
  assert.equal((await rpc(cris, 'league_matchdays', { p_league: l5 })).matchdays[0].status === 'played', !est.some((e) => e.status === 'scheduled'))
  // el administrador juega uno concreto y luego el resto
  const pend = await q(`select id from public.matches where league_id = $1 and status = 'scheduled' limit 1`, [l5])
  if (pend.length) { assert.deepEqual(await rpc(admin, 'admin_play_match', { p_match: pend[0].id }), { status: 'played' }); assert.deepEqual(await rpc(admin, 'admin_play_match', { p_match: pend[0].id }), { ended: true }) }
  await rpc(admin, 'admin_finish_matchday', { p_league: l5 })
  assert.equal((await rpc(cris, 'league_matchdays', { p_league: l5 })).matchdays[0].status, 'played')
  assert.ok((await q("select count(*)::int n from public.admin_audit_logs where action in ('matchday_start','matchday_finish')"))[0].n >= 2)
})

test('una carta modificada vuelve a la liga modificada: nivel y técnicas se conservan al venderla', async () => {
  const l6 = await rpc(admin, 'create_league', { p_name: 'Estado', p_squad_name: 'Jefe E', p_settings: { initial_budget: 90000000 } })
  const cod = (await rpc(admin, 'league_detail', { p_league: l6 })).league.invite_code
  await rpc(cris, 'join_league', { p_code: cod, p_name: 'Cris E' })
  const eJefe = (await q("select id from public.squads where name = 'Jefe E'"))[0].id
  const sc = (await q('select id, card_id from public.squad_cards where squad_id = $1 order by id limit 1', [eJefe]))[0]
  await db.query('update public.squad_cards set level = 42, xp = 77 where id = $1', [sc.id])
  const antes = (await q('select technique_id from public.squad_card_techniques where squad_card_id = $1 order by slot', [sc.id])).map((r) => r.technique_id)
  await rpc(admin, 'sell_card', { p_card: sc.id })
  assert.equal((await q('select count(*)::int n from public.squad_cards where id = $1', [sc.id]))[0].n, 0)
  const st = (await q('select * from public.league_card_state where league_id = $1 and card_id = $2', [l6, sc.card_id]))[0]
  assert.equal(st.level, 42); assert.deepEqual(st.techniques.map((t: Fila) => t.technique_id), antes)
  // otro jugador la consigue (se la damos como el mercado: alta + técnicas aleatorias, que no deben añadirse)
  await db.query('begin')
  const eCris = (await q("select id from public.squads where name = 'Cris E'"))[0].id
  const nuevo = (await q('insert into public.squad_cards (squad_id, league_id, card_id) values ($1, $2, $3) returning id', [eCris, l6, sc.card_id]))[0].id
  await db.query('select public._assign_techniques($1, $2)', [nuevo, sc.card_id])
  await db.query('commit')
  const c = (await q('select level, xp from public.squad_cards where id = $1', [nuevo]))[0]
  assert.equal(c.level, 42); assert.equal(c.xp, 77)
  assert.deepEqual((await q('select technique_id from public.squad_card_techniques where squad_card_id = $1 order by slot', [nuevo])).map((r) => r.technique_id), antes)
  // y la estadística de rating de partido usa ese nivel
  assert.equal(await q('select public._card_level($1, $2) l', [l6, sc.card_id]).then((r) => r[0].l), 42)
})
