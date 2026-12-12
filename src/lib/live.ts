import { useEffect, useRef } from 'react'
import { supabase } from './supabase'

export type LiveSpec = { table: string; filter?: string }

/**
 * Avisa en directo (Supabase Realtime) cuando cambia algo en las tablas indicadas.
 * `onChange(deleted)` se llama con un pequeño retraso para juntar ráfagas; `deleted` es true si hubo un borrado.
 * Si Realtime no conecta, consulta cada 30 s; al volver a la pestaña también se actualiza.
 */
export function useLive(name: string, specs: LiveSpec[], onChange: (deleted: boolean) => void, enabled = true) {
  const cb = useRef(onChange)
  cb.current = onChange
  const key = JSON.stringify(specs)
  useEffect(() => {
    if (!enabled) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let deleted = false
    let connected = false
    const fire = (del: boolean) => { deleted = deleted || del; clearTimeout(timer); timer = setTimeout(() => { const d = deleted; deleted = false; cb.current(d) }, 500) }
    let ch = supabase.channel(`live-${name}`)
    for (const s of JSON.parse(key) as LiveSpec[])
      ch = ch.on('postgres_changes', { event: '*', schema: 'public', table: s.table, ...(s.filter ? { filter: s.filter } : {}) }, (p) => fire(p.eventType === 'DELETE'))
    ch.subscribe((st) => { connected = st === 'SUBSCRIBED' })
    const poll = setInterval(() => { if (!connected) fire(false) }, 30000)
    const onVisible = () => { if (document.visibilityState === 'visible') fire(false) }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(timer); clearInterval(poll); document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [name, key, enabled])
}
