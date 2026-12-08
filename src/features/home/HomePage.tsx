import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../auth/AuthProvider'

export function HomePage() {
  const { profile } = useAuth()
  const [pending, setPending] = useState<number | null>(null)
  const admin = profile?.role === 'admin'

  useEffect(() => {
    if (!admin) return
    supabase.from('users_profiles').select('id', { count: 'exact', head: true }).eq('status', 'pending')
      .then(({ count }) => setPending(count))
  }, [admin])

  return (
    <>
      <h1>Hola, {profile?.display_name}</h1>
      <section className="card">
        <h2>Tu cuenta está activa</h2>
        <p>Los personajes, tu plantilla, el mercado y las ligas llegarán en las próximas fases.</p>
      </section>
      {admin && pending !== null && (
        <section className="card">
          <h2>Cuentas por activar: {pending}</h2>
          <Link to="/usuarios">Ir a Usuarios</Link>
        </section>
      )}
    </>
  )
}
