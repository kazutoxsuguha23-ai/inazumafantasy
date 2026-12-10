// Simula lo mínimo de Supabase (esquema auth y roles) sobre un PostgreSQL en memoria.
import { readFileSync, readdirSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const STUB = `
create role anon nologin;
create role authenticated nologin;
create role service_role nologin;
create schema auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text unique);
create function auth.uid() returns uuid language sql stable as
  $$ select nullif(current_setting('request.jwt.sub', true), '')::uuid $$;
grant usage on schema auth, public to anon, authenticated;
grant execute on function auth.uid() to anon, authenticated;
-- Supabase puede conceder permisos por defecto; los reproducimos para comprobar que se revocan.
alter default privileges in schema public grant all on tables to anon, authenticated;
alter default privileges in schema public grant execute on functions to anon, authenticated;
`

export async function crearBase() {
  const db = new PGlite()
  await db.exec(STUB)
  const dir = new URL('../migrations/', import.meta.url)
  for (const file of readdirSync(dir).sort()) await db.exec(readFileSync(new URL(file, dir), 'utf8'))
  return db
}

export async function registrar(db: PGlite, username: string) {
  const r = await db.query<{ id: string }>('insert into auth.users (email) values ($1) returning id', [
    `${username}@jugadores.inazuma.invalid`,
  ])
  return r.rows[0].id
}

/** Ejecuta SQL con la identidad y los permisos de un usuario del navegador. */
export async function como<T>(db: PGlite, userId: string | null, sql: string, params: unknown[] = []) {
  await db.query("select set_config('request.jwt.sub', $1, false)", [userId ?? ''])
  await db.exec(`set role ${userId ? 'authenticated' : 'anon'}`)
  try {
    return (await db.query<T>(sql, params)).rows
  } finally {
    await db.exec('reset role')
  }
}
