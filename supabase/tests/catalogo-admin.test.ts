import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'
import { cargarCatalogo, recalcular } from './cargar.ts'

type Fila = Record<string, any>
let db: PGlite
let admin: string, normal: string

const rpc = async (uid: string, fn: string, args: Record<string, unknown> = {}) => {
  const claves = Object.keys(args)
  const filas = await como<{ r: any }>(db, uid, `select public.${fn}(${claves.map((k, i) => `${k} => $${i + 1}`).join(', ')}) as r`, claves.map((k) => args[k]))
  return filas[0].r
}
const carta = async (id: number) => (await db.query<Fila>('select * from public.cards where id = $1', [id])).rows[0]
const auditoria = async (accion: string) => (await db.query<Fila>('select details from public.admin_audit_logs where action = $1 order by id', [accion])).rows
const reparto = async () => Object.fromEntries((await db.query<{ id: string; n: number }>('select rarity_id as id, count(*)::int as n from public.cards where rarity_id is not null group by 1')).rows.map((r) => [r.id, r.n]))

before(async () => {
  db = await crearBase()
  await cargarCatalogo(db)
  await recalcular(db)
  admin = await registrar(db, 'jefe')
  normal = await registrar(db, 'normal')
  await db.query("update public.users_profiles set role = 'admin', status = 'active' where id = $1", [admin])
  await db.query("update public.users_profiles set status = 'active' where id = $1", [normal])
})

test('solo un administrador puede tocar el catálogo', async () => {
  await assert.rejects(rpc(normal, 'admin_update_card', { p_card: 1, p_value: 5 }), /solo_admin/)
  await assert.rejects(rpc(normal, 'admin_update_rarity', { p_id: 'rare', p_name: 'X1', p_color: '#112233', p_weight: 1, p_price_min: 0, p_price_max: 1, p_multiplier: 1 }), /solo_admin/)
  await assert.rejects(rpc(normal, 'admin_recompute_catalog'), /solo_admin/)
  assert.equal((await auditoria('card_update')).length, 0)
})

test('cambiar una carta la bloquea frente a recálculos y queda auditado', async () => {
  const antes = await carta(1)
  await rpc(admin, 'admin_update_card', { p_card: 1, p_rarity: 'mythic', p_value: 9990000 })
  let c = await carta(1)
  assert.equal(c.rarity_id, 'mythic'); assert.equal(Number(c.value), 9990000)
  assert.ok(c.rarity_locked && c.value_locked)
  await rpc(admin, 'admin_recompute_catalog')
  c = await carta(1)
  assert.equal(c.rarity_id, 'mythic', 'el recálculo respeta lo fijado a mano'); assert.equal(Number(c.value), 9990000)
  const log = (await auditoria('card_update'))[0].details
  assert.equal(log.carta, 1); assert.equal(log.antes.rareza, antes.rarity_id)
  assert.equal((await auditoria('catalog_recompute')).length, 1)
})

test('los datos incorrectos se rechazan sin cambiar nada', async () => {
  const antes = await carta(2)
  await assert.rejects(rpc(admin, 'admin_update_card', { p_card: 2, p_rarity: 'divina' }), /rareza_no_existe/)
  await assert.rejects(rpc(admin, 'admin_update_card', { p_card: 2, p_value: -1 }), /valor_invalido/)
  await assert.rejects(rpc(admin, 'admin_update_card', { p_card: 999999, p_value: 1 }), /carta_no_existe/)
  assert.deepEqual(await carta(2), antes)
  const n = (await auditoria('card_update')).length
  await rpc(admin, 'admin_update_card', { p_card: 2 })
  assert.equal((await auditoria('card_update')).length, n, 'sin cambios no se audita')
})

test('desactivar una carta la oculta y recalcula los equipos', async () => {
  const { rows } = await db.query<{ id: number }>(`select m.card_id as id from public.official_team_cards m
    join public.cards c on c.id = m.card_id where m.team_id = 'raimon' and c.is_playable and c.position = 'POR' order by m.card_id`)
  const { rows: antes } = await db.query<{ member_count: number }>("select member_count from public.official_teams where id = 'raimon'")
  await rpc(admin, 'admin_update_card', { p_card: rows[0].id, p_active: false })
  const { rows: despues } = await db.query<{ member_count: number }>("select member_count from public.official_teams where id = 'raimon'")
  assert.equal(despues[0].member_count, antes[0].member_count - 1)
  const hallada = await como<Fila>(db, normal, 'select * from public.catalog_search_cards(p_search => $1, p_limit => 100)', ['Mark Evans'])
  assert.ok(hallada.every((c) => c.id !== rows[0].id) || rows[0].id !== 1)
  await assert.rejects(como(db, normal, 'select public.catalog_card_detail($1)', [rows[0].id]), /carta_no_existe/)
  await rpc(admin, 'admin_update_card', { p_card: rows[0].id, p_active: true })
  assert.equal((await carta(rows[0].id)).is_active, true)
})

test('cambiar los pesos de rareza reparte de nuevo las cartas', async () => {
  const resumen = await rpc(admin, 'admin_update_rarity', { p_id: 'common', p_name: 'Común', p_color: '#9aa4c7', p_weight: 10, p_price_min: 300000, p_price_max: 800000, p_multiplier: 1 })
  const esperado = (10 / (10 + 25 + 18 + 10 + 5 + 2)) * 5283
  assert.ok(Math.abs(resumen.by_rarity.common - esperado) <= 1.5, `comunes: ${resumen.by_rarity.common}, esperadas ${esperado}`)
  const r = await reparto()
  assert.equal(Object.values(r).reduce((a, b) => a + b, 0), 5283)
  assert.equal((await auditoria('rarity_update')).length, 1)
})

test('una rareza con datos inválidos no se aplica', async () => {
  const base = { p_id: 'rare', p_name: 'Raro', p_color: '#4aa3ff', p_weight: 18, p_price_min: 1500000, p_price_max: 3000000, p_multiplier: 1.08 }
  const antes = await reparto()
  for (const malo of [{ p_color: 'rojo' }, { p_weight: -1 }, { p_price_max: 1 }, { p_multiplier: 9 }, { p_name: 'x' }, { p_multiplier: null }]) {
    await assert.rejects(rpc(admin, 'admin_update_rarity', { ...base, ...malo }), /rareza_invalida/)
  }
  await assert.rejects(rpc(admin, 'admin_update_rarity', { ...base, p_id: 'nada' }), /rareza_no_existe/)
  assert.deepEqual(await reparto(), antes)
})

test('si todos los pesos suman cero no se recalcula nada y el cambio se deshace', async () => {
  await db.query('update public.rarities set weight = 0 where id <> $1', ['mythic'])
  await assert.rejects(
    rpc(admin, 'admin_update_rarity', { p_id: 'mythic', p_name: 'Mítico', p_color: '#ff5d73', p_weight: 0, p_price_min: 12000000, p_price_max: 25000000, p_multiplier: 1.26 }),
    /pesos_invalidos/,
  )
  const { rows } = await db.query<{ weight: string }>("select weight from public.rarities where id = 'mythic'")
  assert.equal(Number(rows[0].weight), 2, 'el peso no cambió')
})
