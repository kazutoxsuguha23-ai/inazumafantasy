import { useCallback, useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { rpc } from '../../lib/catalog'
import { supabase } from '../../lib/supabase'

type Note = { id: number; kind: string; title: string; body: string; link: string | null; created_at: string; read_at: string | null }
type Inbox = { unread: number; rows: Note[] }

function ago(iso: string) {
  const s = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 1000))
  if (s < 60) return 'ahora'
  if (s < 3600) return `hace ${Math.floor(s / 60)} min`
  if (s < 86400) return `hace ${Math.floor(s / 3600)} h`
  return `hace ${Math.floor(s / 86400)} d`
}

/** Campana de notificaciones de todas las ligas del usuario. Se actualiza en directo por Realtime. */
export function NotificationsBell({ userId }: { userId: string }) {
  const navigate = useNavigate()
  const [inbox, setInbox] = useState<Inbox>({ unread: 0, rows: [] })
  const [open, setOpen] = useState(false)
  const [live, setLive] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  const load = useCallback(() => { rpc<Inbox>('my_notifications', { p_limit: 40 }).then(setInbox).catch(() => {}) }, [])
  useEffect(load, [load])
  useEffect(() => {
    const ch = supabase.channel(`avisos-${userId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` }, () => load())
      .subscribe((st) => setLive(st === 'SUBSCRIBED'))
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [userId, load])
  useEffect(() => { if (live) return; const t = setInterval(load, 30000); return () => clearInterval(t) }, [live, load])
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown); document.addEventListener('keydown', onKey)
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey) }
  }, [open])

  async function go(n: Note) {
    setOpen(false)
    if (!n.read_at) { await rpc('mark_notifications_read', { p_ids: [n.id] }).catch(() => {}); load() }
    if (n.link) navigate(n.link)
  }
  async function readAll() { await rpc('mark_notifications_read').catch(() => {}); load() }

  return (
    <div className="bell" ref={box}>
      <button type="button" className="bell-btn" aria-label={inbox.unread ? `Notificaciones: ${inbox.unread} sin leer` : 'Notificaciones'}
        aria-expanded={open} onClick={() => { setOpen(!open); if (!open) load() }}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" /><path d="M13.7 21a2 2 0 0 1-3.4 0" />
        </svg>
        {inbox.unread > 0 && <span className="bell-count">{inbox.unread > 9 ? '9+' : inbox.unread}</span>}
      </button>
      {open && (
        <div className="bell-panel" role="dialog" aria-label="Notificaciones">
          <div className="bell-head"><strong>Notificaciones</strong><button type="button" disabled={!inbox.unread} onClick={readAll}>Marcar todas como leídas</button></div>
          {inbox.rows.length === 0 && <p className="muted bell-empty">No tienes notificaciones.</p>}
          <ul>
            {inbox.rows.map((n) => (
              <li key={n.id}>
                <button type="button" className={n.read_at ? 'note' : 'note unread'} onClick={() => go(n)}>
                  <strong>{n.title}</strong><span>{n.body}</span><em>{ago(n.created_at)}</em>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}
