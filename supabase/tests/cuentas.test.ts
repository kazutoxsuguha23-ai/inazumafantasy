import { test, before } from 'node:test'
import assert from 'node:assert/strict'
import type { PGlite } from '@electric-sql/pglite'
import { crearBase, registrar, como } from './entorno.ts'

let db: PGlite
let admin: string, ana: string, bea: string

before(async () => {
  db = await crearBase()
  admin = await registrar(db, 'jefe')
  ana = await registrar(db, 'ana')
  bea = await registrar(db, 'bea')
  await db.query("update public.users_profiles set role='admin', status='active' where id=$1", [admin])
})

const estado = async (id: string) =>
  (await db.query<{ status: string; role: string }>('select status, role from public.users_profiles where id=$1', [id])).rows[0]

test('una cuenta nueva queda pendiente y sin privilegios', async () => {
  assert.deepEqual(await estado(ana), { status: 'pending', role: 'user' })
})

test('no se admiten nombres repetidos, inválidos ni otros dominios', async () => {
  await assert.rejects(registrar(db, 'ana'))
  await assert.rejects(registrar(db, 'ANA'))
  await assert.rejects(registrar(db, 'a b'))
  await assert.rejects(db.query("insert into auth.users (email) values ('x_y@gmail.com')"))
  await assert.rejects(db.query('insert into auth.users (email) values (null)'))
})

test('una cuenta pendiente solo ve su propio perfil', async () => {
  const filas = await como<{ username: string }>(db, ana, 'select username from public.users_profiles')
  assert.deepEqual(filas.map((f) => f.username), ['ana'])
  assert.equal((await como(db, ana, 'select * from public.admin_audit_logs')).length, 0)
})

test('nadie puede escribir directamente en las tablas', async () => {
  for (const quien of [ana, admin]) {
    await assert.rejects(como(db, quien, "update public.users_profiles set status='active'"), /permission denied/)
    await assert.rejects(como(db, quien, "update public.users_profiles set role='admin'"), /permission denied/)
    await assert.rejects(como(db, quien, 'delete from public.users_profiles'), /permission denied/)
    await assert.rejects(como(db, quien, "insert into public.admin_audit_logs (action) values ('x')"), /permission denied/)
  }
})

test('un visitante sin sesión solo puede hacer ping', async () => {
  await assert.rejects(como(db, null, 'select * from public.users_profiles'), /permission denied/)
  await assert.rejects(como(db, null, 'select public.is_admin()'), /permission denied/)
  await assert.rejects(como(db, null, 'select public.admin_set_user_status($1, $2)', [ana, 'active']), /permission denied/)
  assert.deepEqual(await como(db, null, 'select public.ping() as r'), [{ r: 'ok' }])
})

test('un usuario normal o pendiente no puede usar funciones de administrador', async () => {
  await assert.rejects(como(db, ana, 'select public.admin_set_user_status($1, $2)', [ana, 'active']), /solo_admin/)
  await assert.rejects(como(db, ana, 'select public.admin_set_user_role($1, $2)', [ana, 'admin']), /solo_admin/)
  await assert.rejects(como(db, ana, "select public.update_my_profile('Otra')"), /cuenta_no_activa/)
})

test('el administrador activa, queda auditado y la cuenta ya funciona', async () => {
  await como(db, admin, 'select public.admin_set_user_status($1, $2)', [ana, 'active'])
  assert.equal((await estado(ana)).status, 'active')
  await como(db, ana, "select public.update_my_profile('  Ana Evans  ')")
  const [p] = await como<{ display_name: string }>(db, ana, 'select display_name from public.users_profiles')
  assert.equal(p.display_name, 'Ana Evans')
  const logs = await como<{ action: string }>(db, admin, 'select action from public.admin_audit_logs')
  assert.equal(logs.length, 1)
})

test('el administrador ve a todos y no puede modificarse a sí mismo', async () => {
  assert.equal((await como(db, admin, 'select id from public.users_profiles')).length, 3)
  await assert.rejects(como(db, admin, 'select public.admin_set_user_status($1, $2)', [admin, 'blocked']), /no_sobre_ti_mismo/)
  await assert.rejects(como(db, admin, 'select public.admin_set_user_role($1, $2)', [admin, 'user']), /no_sobre_ti_mismo/)
})

test('valores no válidos y roles sobre cuentas sin activar se rechazan', async () => {
  await assert.rejects(como(db, admin, 'select public.admin_set_user_status($1, $2)', [bea, 'pending']), /estado_invalido/)
  await assert.rejects(como(db, admin, 'select public.admin_set_user_status($1, $2)', [bea, null]), /estado_invalido/)
  await assert.rejects(como(db, admin, 'select public.admin_set_user_role($1, $2)', [bea, 'admin']), /activa_la_cuenta_primero/)
})

test('bloquear quita los permisos al instante, también a un administrador', async () => {
  await como(db, admin, 'select public.admin_set_user_role($1, $2)', [ana, 'admin'])
  assert.equal((await como(db, ana, 'select id from public.users_profiles')).length, 3)
  await como(db, admin, 'select public.admin_set_user_status($1, $2)', [ana, 'blocked'])
  assert.equal((await como(db, ana, 'select id from public.users_profiles')).length, 1)
  await assert.rejects(como(db, ana, 'select public.admin_set_user_status($1, $2)', [bea, 'active']), /solo_admin/)
})

test('el nombre de usuario no se puede cambiar por la puerta de atrás', async () => {
  await assert.rejects(
    db.query("update auth.users set email = 'otro@jugadores.inazuma.invalid' where id = $1", [bea]),
    /usuario_no_modificable/,
  )
})
