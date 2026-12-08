import { useCallback, useEffect, useState } from 'react'
import { supabase, type Profile } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { useAuth } from '../auth/AuthProvider'

const STATUS = { pending: 'Pendiente', active: 'Activa', blocked: 'Bloqueada' }
const ORDER = { pending: 0, active: 1, blocked: 2 }

export function UsersPage() {
  const { profile } = useAuth()
  const [users, setUsers] = useState<Profile[] | null>(null)
  const [error, setError] = useState('')
  const [working, setWorking] = useState('')

  const load = useCallback(async () => {
    const { data, error } = await supabase
      .from('users_profiles')
      .select('id, username, display_name, role, status, created_at')
      .order('created_at', { ascending: false })
      .returns<Profile[]>()
    if (error) return setError(errorMessage(error))
    setError('')
    setUsers([...data].sort((a, b) => ORDER[a.status] - ORDER[b.status]))
  }, [])

  useEffect(() => { load() }, [load])

  async function run(userId: string, fn: string, args: Record<string, string>) {
    setWorking(userId)
    const { error } = await supabase.rpc(fn, { p_user: userId, ...args })
    await load()
    if (error) setError(errorMessage(error))
    setWorking('')
  }

  return (
    <>
      <div className="title-row">
        <h1>Usuarios</h1>
        <button type="button" onClick={load}>Actualizar lista</button>
      </div>
      {error && <p className="message error" role="alert">{error}</p>}
      {!users && !error && <p>Cargando…</p>}
      <ul className="users">
        {users?.map((user) => (
          <li key={user.id} className="card user">
            <div>
              <strong>{user.display_name}</strong>
              <small>@{user.username} · alta {new Date(user.created_at).toLocaleDateString('es-ES')}</small>
            </div>
            <span className={`badge ${user.status}`}>{STATUS[user.status]}{user.role === 'admin' && ' · Admin'}</span>
            {user.id === profile?.id ? (
              <small>Eres tú</small>
            ) : (
              <div className="actions">
                {user.status !== 'active' && (
                  <button type="button" className="primary" disabled={working === user.id}
                    onClick={() => run(user.id, 'admin_set_user_status', { p_status: 'active' })}>Activar</button>
                )}
                {user.status !== 'blocked' && (
                  <button type="button" disabled={working === user.id}
                    onClick={() => run(user.id, 'admin_set_user_status', { p_status: 'blocked' })}>Bloquear</button>
                )}
                {user.status === 'active' && (
                  <button type="button" disabled={working === user.id}
                    onClick={() => {
                      const next = user.role === 'admin' ? 'user' : 'admin'
                      if (window.confirm(`¿${next === 'admin' ? 'Dar' : 'Quitar'} permisos de administrador a ${user.username}?`))
                        run(user.id, 'admin_set_user_role', { p_role: next })
                    }}>{user.role === 'admin' ? 'Quitar admin' : 'Hacer admin'}</button>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </>
  )
}
