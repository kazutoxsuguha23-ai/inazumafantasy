import { useState, type FormEvent } from 'react'

export type Cfg = Record<string, any>

export const DEFAULT_CFG: Cfg = {
  initial_budget: 20000000, roster_size: 18, min_roster: 11, max_roster: 30, max_players: 8, season_matchdays: 10,
  market_enabled: true, market_size: 12, market_cycle_hours: 12, market_markup_percent: 100, tech_market_size: 8,
  sell_percent: 70, income_percent: 2, income_hour_utc: 6, max_cash: 0,
  auction_minutes: 15, auction_min_percent: 50, auction_min_raise: 10000, out_of_position_penalty: 10,
  min_per_position: { POR: 2, DEF: 5, MED: 5, DEL: 4 }, matchday_hours: 24,
  scoring: { appearance: 2, goal_por: 10, goal_def: 8, goal_med: 6, goal_del: 5, assist: 3, save: 1, recovery: 0.5, key_pass: 1, clean_sheet_por: 4, clean_sheet_def: 3, clean_sheet_med: 1, conceded: -1, yellow: -1, red: -3, win: 2, xp_per_match: 25 },
}

const SCORING: [string, string][] = [
  ['appearance', 'Por jugar'], ['goal_por', 'Gol de portero'], ['goal_def', 'Gol de defensa'], ['goal_med', 'Gol de medio'], ['goal_del', 'Gol de delantero'],
  ['assist', 'Asistencia'], ['save', 'Parada'], ['recovery', 'Recuperación'], ['key_pass', 'Pase clave'], ['clean_sheet_por', 'Portería a cero (POR)'],
  ['clean_sheet_def', 'Portería a cero (DEF)'], ['clean_sheet_med', 'Portería a cero (MED)'], ['conceded', 'Por gol encajado (POR/DEF)'], ['yellow', 'Tarjeta amarilla'], ['red', 'Tarjeta roja'], ['win', 'Victoria de su equipo'], ['xp_per_match', 'Experiencia por partido (100 = 1 nivel)'],
]

const GROUPS: { title: string; fields: [string, string][] }[] = [
  { title: 'Liga', fields: [['max_players', 'Máximo de jugadores'], ['season_matchdays', 'Jornadas de la temporada'], ['matchday_hours', 'Horas entre jornadas']] },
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
  const [sc, setSc] = useState<Record<string, string>>(() => Object.fromEntries(SCORING.map(([k]) => [k, String({ ...DEFAULT_CFG.scoring, ...(initial.scoring ?? {}) }[k])])))
  const [open, setOpen] = useState(Boolean(base.market_enabled))

  function submit(e: FormEvent) {
    e.preventDefault()
    const s: Cfg = { market_enabled: open, min_per_position: Object.fromEntries(POS.map((p) => [p, Number(mp[p])])) }
    for (const [k, t] of Object.entries(v)) if (t !== '') s[k] = Number(t)
    s.scoring = Object.fromEntries(SCORING.map(([k]) => [k, Number(sc[k])]))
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
      <fieldset>
        <legend>Puntuación Fantasy (por partido de cada titular)</legend>
        <div className="stat-grid">
          {SCORING.map(([k, l]) => <label key={k}>{l}<input type="number" step="any" value={sc[k]} onChange={(e) => setSc({ ...sc, [k]: e.target.value })} required /></label>)}
        </div>
      </fieldset>
      <button disabled={busy}>{label}</button>
    </form>
  )
}
