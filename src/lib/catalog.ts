import { supabase } from './supabase'

export async function rpc<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args)
  if (error) throw error
  return data as T
}

export const POSITIONS: Record<string, string> = { POR: 'Portero', DEF: 'Defensa', MED: 'Centrocampista', DEL: 'Delantero' }
export const ELEMENTS: Record<string, string> = { fire: 'Fuego', forest: 'Bosque', mountain: 'Montaña', wind: 'Aire', void: 'Vacío' }
export const TECH_TYPES: Record<string, string> = { shoot: 'Tiro', dribble: 'Regate', block: 'Bloqueo', catch: 'Parada' }
export const STATS: [string, string][] = [
  ['power', 'Potencia'], ['control', 'Control'], ['technique', 'Técnica'], ['pressure', 'Presión'],
  ['physical', 'Físico'], ['agility', 'Agilidad'], ['intelligence', 'Inteligencia'],
]

export const formatMoney = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toLocaleString('es-ES', { maximumFractionDigits: 2 })} M` : n.toLocaleString('es-ES')

export type Rarity = { id: string; name: string; color: string; multiplier: number }
export type Filters = {
  games: { code: string; name: string }[]
  rarities: Rarity[]
  teams: { id: string; name: string; ready: boolean }[]
}
export type CardRow = {
  id: number; name: string; nickname: string | null; image_url: string | null; game_code: string; position: string
  element: string; rarity_id: string | null; value: number; team_main: string | null; in_ready_team: boolean
  is_playable: boolean; base_total: number; boosted_total: number; total_count: number
}
export type TechniqueRow = {
  id: string; name: string; type: string; element: string | null; power: number; power_estimated: boolean; cost: number
  price: number; description: string | null; image_url: string | null; learner_count: number; total_count: number
}
export type TeamRow = {
  id: string; name: string; image_url: string | null; member_count: number; character_count: number
  goalkeeper_count: number; is_ready: boolean
}
