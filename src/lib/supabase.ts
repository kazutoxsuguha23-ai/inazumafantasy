import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY

export const configured = Boolean(url && key)
// Si falta la configuración, main.tsx muestra un aviso y este cliente no se usa.
export const supabase = (configured ? createClient(url, key) : null) as SupabaseClient

export type Profile = {
  id: string
  username: string
  display_name: string
  role: 'user' | 'admin'
  status: 'pending' | 'active' | 'blocked'
  created_at: string
}
