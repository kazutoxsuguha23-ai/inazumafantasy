import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular, upsertar, leerCatalogo } from './cargar.ts'
import { TABLAS } from '../../scripts/catalogo/tablas.ts'

type Fila = Record<string, any>
let db: PGlite
let datos: Record<string, Fila[]>
let resumen: Fila
let activo: string, pendiente: string

const llamar = async (uid: string | null, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  return como<Fila>(db, uid, `select * from public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')})`, claves.map((k) => args[k]))
}
const detalle = async (id: number, uid = activo) => (await como<{ r: Fila }>(db, uid, 'select public.catalog_card_detail($1) as r', [id]))[0].r

before(async () => {
  db = await crearBase()
  datos = await cargarCatalogo(db)
  resumen = await recalcular(db)
  activo = await registrar(db, 'activo')
  pendiente = await registrar(db, 'pendiente')
  await db.query("update public.users_profiles set status = 'active' where id = $1", [activo])
})

test('se cargan todas las filas del catálogo', async () => {
  for (const t of TABLAS) {
    const { rows } = await db.query<{ n: number }>(`select count(*)::int as n from public.${t.nombre}${t.nombre === 'official_teams' ? " where id <> 'restos'" : t.nombre === 'official_team_cards' ? " where team_id <> 'restos'" : ''}`)
    assert.equal(rows[0].n, datos[t.nombre].length, t.nombre)
  }
  assert.equal(resumen.cards, 5740)
  assert.equal(resumen.playable, 5563)
})

test('los equipos que pueden jugar se calculan igual que a mano', async () => {
  const jugables = new Map(datos.cards.filter((c) => c.is_playable).map((c) => [c.id, c]))
  const porEquipo = new Map<string, Fila[]>()
  for (const m of datos.official_team_cards) {
    const c = jugables.get(m.card_id)
    if (c) porEquipo.set(m.team_id, [...(porEquipo.get(m.team_id) ?? []), c])
  }
  const listos = new Set<string>()
  for (const [id, cartas] of porEquipo) {
    const personajes = new Set(cartas.map((c) => c.character_id))
    const porteros = new Set(cartas.filter((c) => c.position === 'POR').map((c) => c.character_id))
    if (personajes.size >= 11 && porteros.size >= 1) listos.add(id)
  }
  const { rows } = await db.query<{ id: string }>('select id from public.official_teams where is_ready')
  assert.deepEqual(rows.map((r) => r.id).sort(), [...listos, 'restos'].sort())   // 'restos' recoge a los demás
  assert.equal(resumen.teams_ready, listos.size + 1)
  const enListos = new Set(datos.official_team_cards.filter((m) => listos.has(m.team_id) && jugables.has(m.card_id)).map((m) => m.card_id))
  assert.ok(enListos.size < jugables.size)
  assert.equal(resumen.in_ready_teams, jugables.size, 'con Restos, toda carta jugable pertenece a un equipo que juega')
  assert.ok(listos.size < datos.official_teams.length, 'hay equipos sin plantilla suficiente');
})

test('las rarezas se reparten según los pesos configurados', async () => {
  const { rows: r } = await db.query<{ id: string; weight: string }>('select id, weight from public.rarities')
  const suma = r.reduce((a, x) => a + Number(x.weight), 0)
  for (const { id, weight } of r) {
    const esperado = (Number(weight) / suma) * resumen.playable
    assert.ok(Math.abs(resumen.by_rarity[id] - esperado) <= 1.5, `${id}: ${resumen.by_rarity[id]} frente a ${esperado}`)
  }
  assert.equal(Object.values<number>(resumen.by_rarity).reduce((a, b) => a + b, 0), resumen.playable)
})

test('los precios respetan el rango de su rareza y suben con la puntuación', async () => {
  const { rows: fuera } = await db.query(
    `select c.id from public.cards c join public.rarities r on r.id = c.rarity_id
      where c.is_playable and (c.value < r.price_min or c.value > r.price_max or c.value % 10000 <> 0)`)
  assert.equal(fuera.length, 0)
  const { rows: desorden } = await db.query(
    `select 1 from public.cards a join public.cards b on a.rarity_id = b.rarity_id and a.score < b.score and a.value > b.value
      where a.is_playable and b.is_playable limit 1`)
  assert.equal(desorden.length, 0)
  const { rows: vacias } = await db.query("select id from public.cards where not is_playable and (rarity_id is not null or value <> 0)")
  assert.equal(vacias.length, 0, 'el personal no jugable no tiene rareza ni precio')
})

test('el precio de las técnicas depende de su potencia', async () => {
  const { rows } = await db.query<{ power: number; price: string }>('select power, price from public.techniques')
  for (const t of rows) assert.equal(Number(t.price), Math.round((t.power * 4000) / 1000) * 1000)
})

test('recalcular dos veces da el mismo resultado y reimportar no pisa rarezas ni precios', async () => {
  const antes = (await db.query('select id, rarity_id, value from public.cards order by id')).rows
  await recalcular(db)
  assert.deepEqual((await db.query('select id, rarity_id, value from public.cards order by id')).rows, antes)
  const cartas = leerCatalogo().cards
  await upsertar(db, 'cards', cartas, ['id'])
  assert.deepEqual((await db.query('select id, rarity_id, value from public.cards order by id')).rows, antes)
})

test('sin cuenta activa no se ve ni se pide nada del catálogo', async () => {
  assert.equal((await como(db, pendiente, 'select id from public.cards')).length, 0)
  assert.equal((await como(db, pendiente, 'select id from public.techniques')).length, 0)
  await assert.rejects(llamar(pendiente, 'catalog_search_cards'), /cuenta_no_activa/)
  await assert.rejects(llamar(pendiente, 'catalog_teams'), /cuenta_no_activa/)
  await assert.rejects(llamar(pendiente, 'catalog_search_techniques'), /cuenta_no_activa/)
  await assert.rejects(llamar(pendiente, 'catalog_filters'), /cuenta_no_activa/)
  await assert.rejects(llamar(pendiente, 'catalog_card_detail', { p_id: 1 }), /cuenta_no_activa/)
  await assert.rejects(como(db, null, 'select * from public.cards'), /permission denied/)
  await assert.rejects(llamar(null, 'catalog_search_cards'), /permission denied/)
})

test('una cuenta activa solo puede leer: ninguna escritura ni función interna', async () => {
  for (const tabla of ['cards', 'card_statistics', 'rarities', 'techniques', 'official_teams', 'card_learnsets']) {
    await assert.rejects(como(db, activo, `delete from public.${tabla}`), /permission denied/, tabla)
  }
  await assert.rejects(como(db, activo, 'update public.cards set value = 0'), /permission denied/)
  await assert.rejects(como(db, activo, "update public.rarities set weight = 0"), /permission denied/)
  await assert.rejects(como(db, activo, "insert into public.games (code, name, sort_order) values ('X','X',99)"), /permission denied/)
  await assert.rejects(como(db, activo, 'select public.recompute_catalog()'), /permission denied/)
  assert.ok((await como(db, activo, 'select id from public.cards limit 3')).length === 3)
})

test('la búsqueda filtra, ordena y pagina', async () => {
  const todas = await llamar(activo, 'catalog_search_cards', { p_limit: 100 })
  assert.equal(todas.length, 100)
  assert.equal(Number(todas[0].total_count), 5563, 'por defecto no incluye al personal no jugable')
  assert.ok(todas.every((c) => c.is_playable))

  const pagina2 = await llamar(activo, 'catalog_search_cards', { p_limit: 100, p_offset: 100 })
  assert.equal(new Set([...todas, ...pagina2].map((c) => c.id)).size, 200, 'las páginas no se repiten')
  assert.equal((await llamar(activo, 'catalog_search_cards', { p_limit: 5000 })).length, 100, 'el límite máximo es 100')

  const pos = await llamar(activo, 'catalog_search_cards', { p_position: 'POR', p_limit: 100 })
  assert.equal(Number(pos[0].total_count), datos.cards.filter((c) => c.is_playable && c.position === 'POR').length)
  assert.ok(pos.every((c) => c.position === 'POR'))

  const combo = await llamar(activo, 'catalog_search_cards', { p_game: 'VR', p_element: 'fire', p_rarity: 'rare', p_limit: 100 })
  assert.ok(combo.length > 0 && combo.every((c) => c.game_code === 'VR' && c.element === 'fire' && c.rarity_id === 'rare'))

  const equipo = await llamar(activo, 'catalog_search_cards', { p_team: 'zeus', p_limit: 100 })
  const esperado = new Set(datos.official_team_cards.filter((m) => m.team_id === 'zeus').map((m) => m.card_id))
  const jugables = datos.cards.filter((c) => c.is_playable && esperado.has(c.id)).length
  assert.equal(Number(equipo[0].total_count), jugables)
  assert.ok(jugables >= 11)

  const listas = await llamar(activo, 'catalog_search_cards', { p_only_ready: true, p_limit: 1 })
  assert.equal(Number(listas[0].total_count), resumen.in_ready_teams)

  const porValor = await llamar(activo, 'catalog_search_cards', { p_sort: 'value', p_limit: 50 })
  for (let i = 1; i < porValor.length; i++) assert.ok(Number(porValor[i - 1].value) >= Number(porValor[i].value))
  const porTotal = await llamar(activo, 'catalog_search_cards', { p_sort: 'total', p_limit: 50 })
  for (let i = 1; i < porTotal.length; i++) assert.ok(porTotal[i - 1].boosted_total >= porTotal[i].boosted_total)
  await assert.rejects(llamar(activo, 'catalog_search_cards', { p_sort: 'name; drop table cards' }), /orden_invalido/)

  const personal = await llamar(activo, 'catalog_search_cards', { p_include_staff: true, p_limit: 1 })
  assert.equal(Number(personal[0].total_count), 5740)
})

test('el buscador encuentra por nombre y no trata % ni _ como comodines', async () => {
  const mark = await llamar(activo, 'catalog_search_cards', { p_search: '  mark evans ', p_limit: 100 })
  const esperadas = datos.cards.filter((c) => c.name === 'Mark Evans' && c.is_playable).length
  assert.ok(esperadas >= 4)
  assert.equal(mark.length, esperadas)
  assert.ok(mark.every((c) => c.name === 'Mark Evans'))
  assert.equal((await llamar(activo, 'catalog_search_cards', { p_search: '%' })).length, 0)
  assert.equal((await llamar(activo, 'catalog_search_cards', { p_search: '_____' })).length, 0)
  assert.equal((await llamar(activo, 'catalog_search_cards', { p_search: "'; select 1 --" })).length, 0)
})

test('el multiplicador de rareza se aplica a las estadísticas', async () => {
  const filas = await llamar(activo, 'catalog_search_cards', { p_rarity: 'mythic', p_limit: 5 })
  for (const c of filas) assert.equal(c.boosted_total, Math.round(c.base_total * 1.26))
  const comunes = await llamar(activo, 'catalog_search_cards', { p_rarity: 'common', p_limit: 5 })
  for (const c of comunes) assert.equal(c.boosted_total, c.base_total)
})

test('la ficha reúne estadísticas, rareza, equipos, técnicas y otras versiones', async () => {
  const f = await detalle(1)
  assert.equal(f.card.name, 'Mark Evans')
  assert.equal(f.card.position, 'POR')
  assert.equal(f.stats.total, 689)
  assert.ok(f.rarity && f.rarity.color.startsWith('#'))
  assert.ok(f.teams.some((t: Fila) => t.name === 'Raimon'))
  assert.ok(f.techniques.some((t: Fila) => t.name === 'God Hand' && t.learn_level === 13))
  assert.ok(f.techniques.length >= 3 && f.techniques.every((t: Fila) => ['shoot', 'dribble', 'block', 'catch'].includes(t.type)))
  const otras = datos.cards.filter((c) => c.name === 'Mark Evans' && c.is_playable && c.id !== 1).length
  assert.equal(f.versions.length, otras)
  assert.ok(f.versions.every((v: Fila) => v.name === 'Mark Evans' && v.id !== 1))
  assert.ok(!f.teams.some((t: Fila) => t.name === 'Inazuma National'), 'esa es otra versión (otra carta)')
  await assert.rejects(detalle(999999), /carta_no_existe/)
})

test('los equipos se listan con los que pueden jugar primero', async () => {
  const todos = await llamar(activo, 'catalog_teams')
  assert.equal(todos.length, 197)
  const primeraNoLista = todos.findIndex((t) => !t.is_ready)
  assert.ok(todos.slice(primeraNoLista).every((t) => !t.is_ready), 'primero los listos, después el resto')
  assert.equal((await llamar(activo, 'catalog_teams', { p_only_ready: true })).length, 181)
  const zeus = await llamar(activo, 'catalog_teams', { p_search: 'zeus' })
  assert.ok(zeus.some((t) => t.id === 'zeus' && t.character_count >= 11 && t.goalkeeper_count >= 1))
})

test('las técnicas se buscan y cuentan quién las aprende', async () => {
  const todas = await llamar(activo, 'catalog_search_techniques', { p_limit: 100 })
  assert.equal(Number(todas[0].total_count), 708, 'por defecto solo las que alguien aprende')
  assert.equal(Number((await llamar(activo, 'catalog_search_techniques', { p_only_learnable: false, p_limit: 1 }))[0].total_count), 761)
  const tiros = await llamar(activo, 'catalog_search_techniques', { p_type: 'shoot', p_element: 'fire', p_limit: 100 })
  assert.ok(tiros.length > 10 && tiros.every((t) => t.type === 'shoot' && t.element === 'fire'))
  const hand = (await llamar(activo, 'catalog_search_techniques', { p_search: 'God Hand', p_limit: 100 })).find((t) => t.id === 'god-hand')!
  assert.equal(Number(hand.learner_count), datos.card_learnsets.filter((l) => l.technique_id === 'god-hand').length)
  assert.ok(Number(hand.price) > 0)
})

test('los filtros devuelven juegos, rarezas y equipos', async () => {
  const f = (await como<{ r: Fila }>(db, activo, 'select public.catalog_filters() as r'))[0].r
  assert.equal(f.games.length, 9)
  assert.equal(f.rarities.length, 6)
  assert.equal(f.teams.length, 197)
})
