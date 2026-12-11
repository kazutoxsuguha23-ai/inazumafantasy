import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { rpc } from '../../lib/catalog'

export type TCard = { card_id: number; name: string; image_url: string | null; position: string; rarity_name: string; rarity_color: string; value: number; level?: number }
export type Trade = {
  id: string; status: 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'expired'; cash: number; message: string | null
  created_at: string; expires_at: string; direction: 'in' | 'out'; from_name: string; to_name: string; give: TCard[]; get: TCard[]
}
export type TradesCtx = { list: Trade[]; reload: () => void }

/** Intercambios de la liga con actualización en directo (y comprobación cada 30 s si no hay conexión en directo). */
export function useTrades(league: string, enabled: boolean): TradesCtx {
  const [list, setList] = useState<Trade[]>([])
  const [live, setLive] = useState(false)
  const reload = useCallback(() => { if (enabled) rpc<Trade[]>('league_trades', { p_league: league }).then(setList).catch(() => {}) }, [league, enabled])
  useEffect(reload, [reload])
  useEffect(() => {
    if (!enabled) return
    const ch = supabase.channel(`trades-${league}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'trades', filter: `league_id=eq.${league}` }, () => reload())
      .subscribe((st) => setLive(st === 'SUBSCRIBED'))
    const onVisible = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [league, enabled, reload])
  useEffect(() => { if (live || !enabled) return; const t = setInterval(reload, 30000); return () => clearInterval(t) }, [live, enabled, reload])
  return { list, reload }
}
