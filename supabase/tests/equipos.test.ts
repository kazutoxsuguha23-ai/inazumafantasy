import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, ana: string, bea: string, pendiente: string
let liga: string, equipoAna: string, equipoBea: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const cast = (v: unknown) => (Array.isArray(v) ? '::uuid[]' : '')
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}${cast(args[k])}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const detalle = (uid: string, id: string) => rpc(uid, 'squad_detail', { p_squad: id })

before(async () => {
  db = await crearBase()
  await cargarCatalogo(db)
  await recalcular(db)
  admin = await registrar(db, 'jefe'); ana = await registrar(db, 'ana'); bea = await registrar(db, 'bea'); pendiente = await registrar(db, 'pend')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = any($1)", [[ana, bea]])
  liga = await rpc(admin, 'admin_create_league', { p_name: 'Liga Raimon', p_settings: { initial_budget: 15000000 } })
  equipoAna = await rpc(ana, 'create_squad', { p_league: liga, p_name: 'Raimon Ana' })
  equipoBea = await rpc(bea, 'create_squad', { p_league: liga, p_name: 'Zeus Bea' })
})

test('Restos recoge las cartas sin equipo que pueda jugar y puede jugar partidos', async () => {
  const [r] = (await db.query<Fila>("select * from public.official_teams where id = 'restos'")).rows
  assert.equal(r.is_ready, true)
  assert.ok(r.character_count > 2000 && r.goalkeeper_count > 50)
  const sin = (await db.query<Fila>(`select count(*)::int n from public.cards c where is_playable and is_active and not exists (
    select 1 from public.official_team_cards m join public.official_teams t on t.id = m.team_id where m.card_id = c.id and t.is_ready and t.id <> 'restos')`)).rows[0].n
  assert.equal(r.member_count, sin)
  assert.equal((await db.query<Fila>('select count(*)::int n from public.cards where is_playable and not in_ready_team')).rows[0].n, 0)
})

test('crear equipo: presupuesto de la liga, reparto al azar con mínimos, técnicas 1-4 y once válido', async () => {
  const d = await detalle(ana, equipoAna)
  assert.equal(d.squad.budget, 15000000)
  assert.equal(d.cards.length, 18)
  const porPos = (p: string) => d.cards.filter((c: Fila) => c.position === p).length
  assert.ok(porPos('POR') >= 2 && porPos('DEF') >= 5 && porPos('MED') >= 5 && porPos('DEL') >= 4)
  for (const c of d.cards) {
    assert.ok(c.techniques.length <= 4 && (c.techniques.length >= 1 || c.learnable_ids.length === 0), c.name)   // sin técnicas solo si no puede aprender ninguna
    for (const t of c.techniques) assert.ok(c.learnable_ids.includes(t.id), 'solo técnicas que puede aprender')
    assert.equal(c.level, 1)
  }
  const once = d.cards.filter((c: Fila) => c.lineup_slot !== null)
  assert.equal(once.length, 11)
  for (const c of once) assert.equal(c.position, d.slots[c.lineup_slot - 1].position)
  assert.equal(d.valuation.total, d.valuation.budget + d.valuation.cards_value)
})

test('una carta tiene un solo dueño por liga, y las cuentas no se mezclan', async () => {
  const a = (await detalle(ana, equipoAna)).cards.map((c: Fila) => c.card_id)
  const b = (await detalle(bea, equipoBea)).cards.map((c: Fila) => c.card_id)
  assert.equal(new Set([...a, ...b]).size, 36)
  await assert.rejects(detalle(bea, equipoAna), /no_es_tuyo/)
  assert.equal((await detalle(admin, equipoAna)).squad.id, equipoAna, 'el administrador puede mirar')
  assert.equal((await rpc(ana, 'my_squads')).length, 1)
  await assert.rejects(rpc(ana, 'create_squad', { p_league: liga, p_name: 'Otro' }), /ya_tienes_equipo/)
  await assert.rejects(rpc(pendiente, 'my_squads'), /cuenta_no_activa/)
  await assert.rejects(rpc(ana, 'admin_create_league', { p_name: 'Truco' }), /solo_admin/)
  await assert.rejects(rpc(admin, 'create_squad', { p_league: '00000000-0000-0000-0000-000000000000', p_name: 'Nada' }), /liga_no_disponible/)
  await assert.rejects(rpc(admin, 'create_squad', { p_league: liga, p_name: 'x' }), /nombre_invalido/)
  assert.equal((await rpc(ana, 'open_leagues'))[0].my_squad, equipoAna)
  await assert.rejects(como(db, ana, 'select * from public.squad_cards'), /permission denied/)
  await assert.rejects(como(db, ana, 'update public.squads set budget = 999999999'), /permission denied/)
})

test('formaciones: al cambiarla, los titulares se recolocan en huecos de su posición cuando es posible', async () => {
  await rpc(ana, 'set_formation', { p_squad: equipoAna, p_formation: '3-5-2' })
  const d = await detalle(ana, equipoAna)
  assert.equal(d.squad.formation, '3-5-2')
  assert.equal(d.cards.filter((x: Fila) => x.lineup_slot !== null).length, 11, 'los titulares siguen siendo 11')
  assert.equal(d.squad.out_of_position_penalty, 10)
  await rpc(ana, 'auto_lineup', { p_squad: equipoAna })
  const e = await detalle(ana, equipoAna)
  assert.equal(e.cards.filter((c: Fila) => c.lineup_slot !== null).length, 11)
  assert.equal(e.slots.filter((s: Fila) => s.position === 'MED').length, 5)
  await assert.rejects(rpc(ana, 'set_formation', { p_squad: equipoAna, p_formation: '9-9-9' }), /formacion_no_existe/)
  await assert.rejects(rpc(bea, 'set_formation', { p_squad: equipoAna, p_formation: '4-4-2' }), /no_es_tuyo/)
})

test('alineación manual: valida posición, repetidos y propiedad', async () => {
  await rpc(ana, 'set_formation', { p_squad: equipoAna, p_formation: '4-4-2' })
  const d = await detalle(ana, equipoAna)
  const por = (p: string) => d.cards.filter((c: Fila) => c.position === p).map((c: Fila) => c.id)
  const bueno = [por('POR')[1], ...por('DEF').slice(0, 4), ...por('MED').slice(0, 4), ...por('DEL').slice(0, 2)]
  await rpc(ana, 'set_lineup', { p_cards: bueno, p_squad: equipoAna })
  const e = await detalle(ana, equipoAna)
  assert.equal(e.cards.find((c: Fila) => c.id === bueno[0]).lineup_slot, 1)
  const mal = [...bueno]; [mal[0], mal[1]] = [mal[1], mal[0]]
  await rpc(ana, 'set_lineup', { p_cards: mal, p_squad: equipoAna })   // un portero de defensa y viceversa: se permite
  const fuera = await detalle(ana, equipoAna)
  assert.equal(fuera.cards.find((c: Fila) => c.id === bueno[1]).lineup_slot, 1)
  assert.notEqual(fuera.cards.find((c: Fila) => c.id === bueno[1]).position, fuera.slots[0].position, 'fuera de su posición')
  await rpc(ana, 'set_lineup', { p_cards: bueno, p_squad: equipoAna })
  await assert.rejects(rpc(ana, 'set_lineup', { p_cards: [...bueno.slice(0, 10), bueno[1]], p_squad: equipoAna }), /carta_repetida/)
  await assert.rejects(rpc(ana, 'set_lineup', { p_cards: bueno.slice(0, 10), p_squad: equipoAna }), /alineacion_invalida/)
  const ajena = (await detalle(bea, equipoBea)).cards.find((c: Fila) => c.position === 'POR').id
  await assert.rejects(rpc(ana, 'set_lineup', { p_cards: [ajena, ...bueno.slice(1)], p_squad: equipoAna }), /carta_no_es_tuya/)
  assert.equal((await detalle(ana, equipoAna)).cards.find((c: Fila) => c.id === bueno[0]).lineup_slot, 1, 'un intento fallido no cambia nada')
  const vacio = [...bueno]; vacio[10] = null as any
  await rpc(ana, 'set_lineup', { p_cards: vacio, p_squad: equipoAna })
  assert.equal((await detalle(ana, equipoAna)).cards.filter((c: Fila) => c.lineup_slot !== null).length, 10)
})

test('técnicas: enseñar gasta una copia, solo compatibles, se puede cambiar y olvidar', async () => {
  const d = await detalle(ana, equipoAna)
  const carta = d.cards.find((c: Fila) => c.techniques.length < 4 && c.learnable_ids.length > c.techniques.length)
  const tiene = new Set(carta.techniques.map((t: Fila) => t.id))
  const nueva = carta.learnable_ids.find((id: string) => !tiene.has(id))
  const ajena = (await db.query<Fila>(`select id from public.techniques where is_learnable and id <> all($1) limit 1`, [carta.learnable_ids])).rows[0].id
  await assert.rejects(rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: 1, p_technique: nueva }), /sin_stock/)
  await assert.rejects(rpc(ana, 'admin_grant_technique', { p_squad: equipoAna, p_technique: nueva }), /solo_admin/)
  await rpc(admin, 'admin_grant_technique', { p_squad: equipoAna, p_technique: nueva, p_quantity: 2 })
  await rpc(admin, 'admin_grant_technique', { p_squad: equipoAna, p_technique: ajena })
  await assert.rejects(rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: 1, p_technique: ajena }), /tecnica_incompatible/)
  await assert.rejects(rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: 5, p_technique: nueva }), /hueco_invalido/)
  const libre = [1, 2, 3, 4].find((s) => !carta.techniques.some((t: Fila) => t.slot === s))!
  await rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: libre, p_technique: nueva })
  let e = await detalle(ana, equipoAna)
  assert.equal(e.stock.find((t: Fila) => t.id === nueva).quantity, 1)
  assert.ok(e.cards.find((c: Fila) => c.id === carta.id).techniques.some((t: Fila) => t.id === nueva))
  await assert.rejects(rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: libre, p_technique: nueva }), /ya_la_tiene/)
  assert.equal((await detalle(ana, equipoAna)).stock.find((t: Fila) => t.id === nueva).quantity, 1, 'un fallo no gasta copias')
  await rpc(ana, 'forget_technique', { p_card: carta.id, p_slot: libre })
  e = await detalle(ana, equipoAna)
  assert.ok(!e.cards.find((c: Fila) => c.id === carta.id).techniques.some((t: Fila) => t.id === nueva))
  await rpc(ana, 'teach_technique', { p_card: carta.id, p_slot: libre, p_technique: nueva })
  assert.ok(!(await detalle(ana, equipoAna)).stock.some((t: Fila) => t.id === nueva), 'sin copias, desaparece del almacén')
  await assert.rejects(rpc(bea, 'teach_technique', { p_card: carta.id, p_slot: 1, p_technique: nueva }), /no_es_tuyo/)
})

test('renombrar equipo y límites de nombre', async () => {
  await rpc(ana, 'rename_squad', { p_squad: equipoAna, p_name: '  Raimon FC ' })
  assert.equal((await detalle(ana, equipoAna)).squad.name, 'Raimon FC')
  await assert.rejects(rpc(ana, 'rename_squad', { p_squad: equipoAna, p_name: 'a' }), /nombre_invalido/)
})

test('los ajustes de liga se validan', async () => {
  await assert.rejects(rpc(admin, 'admin_create_league', { p_name: 'Mala', p_settings: { roster_size: 5 } }), /ajustes_invalidos/)
  await assert.rejects(rpc(admin, 'admin_create_league', { p_name: 'Mala', p_settings: { roster_size: 12 } }), /ajustes_invalidos/, 'los mínimos (16) no caben en 12')
  await assert.rejects(rpc(admin, 'admin_create_league', { p_name: 'Mala', p_settings: { initial_budget: -1 } }), /ajustes_invalidos/)
  assert.equal((await db.query<Fila>("select count(*)::int n from public.leagues where name = 'Mala'")).rows[0].n, 0, 'no queda nada a medias')
})

test('cada versión de un personaje es una carta distinta, con su propio equipo', async () => {
  const axel = (await db.query<Fila>("select id, team_main, game_code from public.cards where name = 'Axel Blaze' and is_playable order by id")).rows
  const ie = axel.filter((c) => c.game_code === 'IE').map((c) => c.team_main).sort()
  assert.deepEqual(ie, ['Inazuma National', 'Raimon'])
  const miembros = (await db.query<Fila>(`select t.name from public.official_team_cards m join public.official_teams t on t.id = m.team_id
                                          join public.cards c on c.id = m.card_id where c.name = 'Axel Blaze' and c.game_code = 'IE'`)).rows
  assert.equal(miembros.length, 2, 'cada versión solo está en su equipo')
  const dueno = await db.query<Fila>('select 1 from public.cards where id = 2')
  assert.equal(dueno.rows.length, 1, 'la carta original conserva su ID')
  // se puede tener una versión y otro jugador la otra
  const [a, b] = axel.filter((c) => c.game_code === 'IE').map((c) => c.id)
  await db.query('insert into public.squad_cards (squad_id, league_id, card_id) values ($1, $2, $3), ($4, $2, $5)', [equipoAna, liga, a, equipoBea, b])
  await assert.rejects(db.query('insert into public.squad_cards (squad_id, league_id, card_id) values ($1, $2, $3)', [equipoBea, liga, a]), /unique|duplicate/)
})

test('la liga es independiente: otra liga puede tener las mismas cartas', async () => {
  const l2 = await rpc(admin, 'admin_create_league', { p_name: 'Liga dos' })
  const e = await rpc(ana, 'create_squad', { p_league: l2, p_name: 'Ana en dos' })
  assert.equal((await detalle(ana, e)).cards.length, 18)
  assert.equal((await rpc(ana, 'my_squads')).length, 2)
  const d = await rpc(ana, 'league_detail', { p_league: l2 })
  assert.equal(d.my_squad, e); assert.equal(d.cards_owned, 18); assert.equal(d.members.length, 1)
})

test('borrar un usuario borra todo lo suyo, sin errores, y sus cartas vuelven a la liga', async () => {
  const antes = (await rpc(admin, 'league_detail', { p_league: liga }))
  const suyas = (await db.query<Fila>('select count(*)::int n from public.squad_cards where squad_id = $1', [equipoBea])).rows[0].n
  await db.query('delete from auth.users where id = $1', [bea])
  for (const t of ['squads', 'squad_cards', 'squad_lineup', 'squad_card_techniques', 'squad_technique_stock']) {
    const col = t === 'squads' ? 'user_id' : null
    if (col) assert.equal((await db.query<Fila>(`select count(*)::int n from public.squads where user_id = $1`, [bea])).rows[0].n, 0)
  }
  assert.equal((await db.query<Fila>('select count(*)::int n from public.squad_cards where squad_id = $1', [equipoBea])).rows[0].n, 0)
  assert.equal((await db.query<Fila>('select count(*)::int n from public.squad_lineup where squad_id = $1', [equipoBea])).rows[0].n, 0)
  const despues = await rpc(admin, 'league_detail', { p_league: liga })
  assert.equal(despues.cards_free, antes.cards_free + suyas)
  assert.equal(despues.members.length, antes.members.length - 1)
  // borrar al administrador (que creó ligas y tiene auditoría) tampoco da error
  await db.query('delete from auth.users where id = $1', [admin])
  assert.ok((await db.query<Fila>('select count(*)::int n from public.leagues')).rows[0].n >= 2)
})

test('con cualquier formación se puede rellenar el once desde la plantilla inicial', async () => {
  for (const f of ['4-4-2', '4-3-3', '3-5-2', '4-5-1', '3-4-3', '5-3-2', '5-4-1', '4-2-4']) {
    await rpc(ana, 'set_formation', { p_squad: equipoAna, p_formation: f })
    await rpc(ana, 'auto_lineup', { p_squad: equipoAna })
    assert.equal((await detalle(ana, equipoAna)).cards.filter((c: Fila) => c.lineup_slot !== null).length, 11, f)
  }
})
