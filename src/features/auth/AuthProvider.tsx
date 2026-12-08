import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { supabase, type Profile } from '../../lib/supabase'
import { errorMessage } from '../../lib/errors'
import { toAuthEmail } from './username'

type Auth = {
  loading: boolean
  profile: Profile | null
  notice: string
  signIn: (username: string, password: string) => Promise<string | null>
  signUp: (username: string, password: string) => Promise<string | null>
  signOut: () => Promise<void>
  refresh: () => Promise<void>
}

const Context = createContext<Auth | null>(null)

const NOT_ACTIVE = {
  pending: 'Tu cuenta está pendiente. El administrador tiene que activarla antes de que puedas entrar.',
  blocked: 'Tu cuenta está bloqueada. Habla con el administrador.',
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [notice, setNotice] = useState('')
  // Mientras se registra o inicia sesión, la comprobación periódica no debe interferir.
  const busy = useRef(false)

  /** Lee el perfil; si la cuenta no está activa, cierra la sesión. */
  const refresh = useCallback(async () => {
    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session) return setProfile(null)

    const { data, error } = await supabase
      .from('users_profiles')
      .select('id, username, display_name, role, status, created_at')
      .eq('id', auth.session.user.id)
      .maybeSingle<Profile>()
    // Un fallo de red no cierra la sesión; la base de datos sigue protegiendo los datos.
    if (error) throw error

    if (data?.status === 'active') return setProfile(data)
    await supabase.auth.signOut({ scope: 'local' })
    setProfile(null)
    setNotice(data ? NOT_ACTIVE[data.status as 'pending' | 'blocked'] : 'Esa cuenta ya no existe.')
  }, [])

  useEffect(() => {
    const check = () => {
      if (!busy.current) refresh().catch(() => setNotice(errorMessage(null)))
    }
    refresh()
      .catch(() => setNotice(errorMessage(null)))
      .finally(() => setLoading(false))

    // Detecta bloqueos y cierres de sesión sin recargar la página.
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') setProfile(null)
    })
    const timer = window.setInterval(check, 60_000)
    window.addEventListener('focus', check)
    return () => {
      data.subscription.unsubscribe()
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
    }
  }, [refresh])

  async function enter(action: () => Promise<void>): Promise<string | null> {
    busy.current = true
    setNotice('')
    try {
      await action()
      return null
    } catch (error) {
      return errorMessage(error)
    } finally {
      busy.current = false
    }
  }

  const signIn = (username: string, password: string) =>
    enter(async () => {
      const { error } = await supabase.auth.signInWithPassword({ email: toAuthEmail(username), password })
      if (error) throw error
      await refresh()
    })

  const signUp = (username: string, password: string) =>
    enter(async () => {
      const { data, error } = await supabase.auth.signUp({ email: toAuthEmail(username), password })
      if (error) throw error
      // Sin sesión significa que "Confirm email" sigue activado en Supabase.
      if (!data.session) throw { code: 'over_email_send_rate_limit' }
      await supabase.auth.signOut({ scope: 'local' })
      setNotice('Cuenta creada. Avisa al administrador para que la active.')
    })

  const signOut = async () => {
    setNotice('')
    await supabase.auth.signOut({ scope: 'local' })
    setProfile(null)
  }

  return (
    <Context.Provider value={{ loading, profile, notice, signIn, signUp, signOut, refresh }}>
      {children}
    </Context.Provider>
  )
}

export function useAuth(): Auth {
  const value = useContext(Context)
  if (!value) throw new Error('useAuth necesita AuthProvider')
  return value
}
