import { useState, type FormEvent } from 'react'

export type Cfg = Record<string, any>

export const DEFAULT_CFG: Cfg = {
  initial_budget: 20000000, roster_size: 18, min_roster: 11, max_roster: 30, max_players: 8, season_matchdays: 10,
  market_enabled: true, market_size: 12, market_cycle_hours: 12, market_markup_percent: 100, tech_market_size: 8,
  sell_percent: 70, income_percent: 2, income_hour_utc: 6, max_cash: 0,
  auction_minutes: 15, auction_min_percent: 50, auction_min_raise: 10000, out_of_position_penalty: 10,
  min_per_position: { POR: 2, DEF: 5, MED: 5, DEL: 4 },
}

const GROUPS: { title: string; fields: [string, string][] }[] = [
  { title: 'Liga', fields: [['max_players', 'Máximo de jugadores'], ['season_matchdays', 'Jornadas de la temporada']] },
  { title: 'Plantilla', fields: [['initial_budget', 'Presupuesto inicial'], ['roster_size', 'Cartas iniciales'], ['min_roster', 'Mínimo de cartas'], ['max_roster', 'Máximo de cartas']] },
  { title: 'Mercado', fields: [['market_size', 'Cartas en el mercado'], ['market_cycle_hours', 'Horas entre renovaciones'], ['market_markup_percent', '% del valor como precio'], ['tech_market_size', 'Técnicas en su mercado'], ['sell_percent', '% recuperado al vender']] },
  { title: 'Pujas', fields: [['auction_minutes', 'Minutos de una puja'], ['auction_min_percent', '% mínimo para abrir puja'], ['auction_min_raise', 'Subida mínima']] },
  { title: 'Economía y partidos', fields: [['income_percent', '% de ingreso diario'], ['income_hour_utc', 'Hora del ingreso (UTC)'], ['max_cash', 'Límite de caja (0 = sin límite)'], ['out_of_position_penalty', 'Puntos menos fuera de posición']] },
]
const POS = ['POR', 'DEF', 'MED', 'DEL'] as const

/** Menú de personalización de una liga: sirve para crearla y para editarla. */
export function SettingsForm({ initial, label, busy, onSubmit }: { initial: Cfg; label: string; busy?: boolean; onSubmit: (s: Cfg) => void }) {
  const base = { ...DEFAULT_CFG, ...initial }
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(GROUPS.flatMap((g) => g.fields).map(([k]) => [k, String(base[k])])))
  const [mp, setMp] = useState<Record<string, string>>(() => Object.fromEntries(POS.map((p) => [p, String(base.min_per_position?.[p] ?? 0)])))
  const [open, setOpen] = useState(Boolean(base.market_enabled))

  function submit(e: FormEvent) {
    e.preventDefault()
    const s: Cfg = { market_enabled: open, min_per_position: Object.fromEntries(POS.map((p) => [p, Number(mp[p])])) }
    for (const [k, t] of Object.entries(v)) if (t !== '') s[k] = Number(t)
    onSubmit(s)
  }
  return (
    <form onSubmit={submit} className="settings-form">
      {GROUPS.map((g) => (
        <fieldset key={g.title}>
          <legend>{g.title}</legend>
          {g.title === 'Mercado' && <label><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Mercado abierto</label>}
          <div className="stat-grid">
            {g.fields.map(([k, l]) => (
              <label key={k}>{l}<input type="number" step="any" value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} required /></label>
            ))}
          </div>
          {g.title === 'Plantilla' && (
            <>
              <p className="muted">Mínimo garantizado por posición en el reparto inicial:</p>
              <div className="stat-grid">
                {POS.map((p) => <label key={p}>{p}<input type="number" min={0} max={20} value={mp[p]} onChange={(e) => setMp({ ...mp, [p]: e.target.value })} required /></label>)}
              </div>
            </>
          )}
        </fieldset>
      ))}
      <button disabled={busy}>{label}</button>
    </form>
  )
}
