import { useCallback, useEffect, useState } from 'react'
import { rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { supabase } from '../../lib/supabase'

export type Auction = { ends_at: string; top_bid: number; top_is_me: boolean; top_name: string | null }
export type Offer = {
  listing_id: string; price: number; card_id: number; name: string; image_url: string | null; position: string; element: string
  game_code: string; team_main: string | null; rarity_id: string; rarity_name: string; rarity_color: string; value: number; rating: number
  auction: Auction | null; min_bid: number
}
export type TechOffer = { listing_id: string; price: number; id: string; name: string; type: string; element: string | null; power: number; owned: number }
export type MarketState = {
  enabled: boolean; next_refresh_at: string; squad_id: string; budget: number; sell_percent: number
  roster: { count: number; min: number; max: number }; cards: Offer[]; techniques: TechOffer[]; cfg: Record<string, number | boolean>
}

/** Estado del mercado de una liga, sincronizado por Supabase Realtime (con consulta periódica solo si Realtime no conecta). */
export function useMarket(league: string, enabled = true) {
  const [s, setS] = useState<MarketState | null>(null)
  const [error, setError] = useState('')
  const [live, setLive] = useState(false)
  const load = useCallback(() => { if (!enabled) return; rpc<MarketState>('market_state', { p_league: league }).then(setS).catch((e) => setError(errorMessage(e))) }, [league, enabled])
  useEffect(load, [load])
  useEffect(() => {
    if (!enabled) return
    const ch = supabase.channel(`mercado-${league}`)
    for (const table of ['market_listings', 'technique_listings'])
      ch.on('postgres_changes', { event: '*', schema: 'public', table, filter: `league_id=eq.${league}` }, () => load())
    ch.subscribe((status) => setLive(status === 'SUBSCRIBED'))
    const onVisible = () => { if (document.visibilityState === 'visible') load() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [league, load, enabled])
  useEffect(() => { if (live || !enabled) return; const t = setInterval(load, 20000); return () => clearInterval(t) }, [live, load, enabled])
  return { s, error, setError, live, load }
}

/** Reloj de un segundo, solo para las cuentas atrás visibles. */
export function useNow() {
  const [now, setNow] = useState(Date.now())
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t) }, [])
  return now
}

export function clock(ms: number) {
  const t = Math.max(0, Math.round(ms / 1000)), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60
  return h > 0 ? `${h} h ${String(m).padStart(2, '0')} min` : `${m}:${String(s).padStart(2, '0')}`
}

export type MarketCtx = ReturnType<typeof useMarket>
