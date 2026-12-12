import { useEffect, useMemo, useState } from 'react'
import { rpc } from '../../lib/catalog'

type CalMatch = { id: string; home: string; away: string; at: string; status: 'scheduled' | 'played'; home_goals: number; away_goals: number }
type CalDay = { number: number; status: string; starts_at: string; ends_at: string; matches: CalMatch[] }
type Cal = { hours: number; matchdays: CalDay[] }

/** Un color distinto por jornada (repartidos por el círculo cromático). */
export const dayColor = (n: number) => `hsl(${(n * 137.5) % 360} 70% 55%)`
const MONTHS = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre']
const WEEK = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })

/** Calendario mensual de la liga: una leyenda de colores por jornada, los días que dura cada una y los partidos con su hora. */
export function Calendar({ league, version }: { league: string; version: number | string }) {
  const [cal, setCal] = useState<Cal | null>(null)
  const [month, setMonth] = useState<Date | null>(null)
  useEffect(() => {
    rpc<Cal>('league_calendar', { p_league: league }).then((c) => {
      setCal(c)
      setMonth((m) => m ?? (c.matchdays[0] ? new Date(new Date(c.matchdays[0].starts_at).getFullYear(), new Date(c.matchdays[0].starts_at).getMonth(), 1) : new Date(new Date().getFullYear(), new Date().getMonth(), 1)))
    }).catch(() => setCal(null))
  }, [league, version])

  const cells = useMemo(() => {
    if (!month) return []
    const first = new Date(month.getFullYear(), month.getMonth(), 1)
    const offset = (first.getDay() + 6) % 7
    const total = Math.ceil((offset + new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate()) / 7) * 7
    return Array.from({ length: total }, (_, i) => new Date(month.getFullYear(), month.getMonth(), 1 - offset + i))
  }, [month])

  if (!cal || !month) return null
  if (cal.matchdays.length === 0) return <aside className="panel calendar"><h2>Calendario</h2><p className="muted">Aparecerá cuando empiece la temporada.</p></aside>
  const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
  const shift = (n: number) => setMonth(new Date(month.getFullYear(), month.getMonth() + n, 1))
  const today = new Date()

  return (
    <aside className="panel calendar" aria-label="Calendario de la liga">
      <h2>Calendario</h2>
      <div className="cal-nav">
        <button type="button" onClick={() => shift(-1)} aria-label="Mes anterior">‹</button>
        <strong>{MONTHS[month.getMonth()]} {month.getFullYear()}</strong>
        <button type="button" onClick={() => shift(1)} aria-label="Mes siguiente">›</button>
      </div>
      <div className="cal-grid" role="grid">
        {WEEK.map((w) => <div key={w} className="cal-head" role="columnheader">{w}</div>)}
        {cells.map((day) => {
          const start = new Date(day.getFullYear(), day.getMonth(), day.getDate()).getTime(); const end = start + 86400000
          const inDays = cal.matchdays.filter((m) => new Date(m.starts_at).getTime() < end && new Date(m.ends_at).getTime() > start)
          const games = cal.matchdays.flatMap((m) => m.matches.map((x) => ({ ...x, n: m.number }))).filter((x) => sameDay(new Date(x.at), day))
          return (
            <div key={start} className={`cal-day${day.getMonth() !== month.getMonth() ? ' other' : ''}${sameDay(day, today) ? ' today' : ''}`} role="gridcell"
              aria-label={`${day.getDate()} de ${MONTHS[day.getMonth()]}${inDays.length ? ', jornada ' + inDays.map((m) => m.number).join(' y ') : ''}${games.length ? `, ${games.length} partidos` : ''}`}>
              <span className="cal-num">{day.getDate()}</span>
              <div className="cal-bars">{inDays.map((m) => <i key={m.number} style={{ background: dayColor(m.number) }} title={`Jornada ${m.number}`} />)}</div>
              {games.map((g) => (
                <small key={g.id} className="cal-match" style={{ borderLeftColor: dayColor(g.n) }} title={`J${g.n}: ${g.home} ${g.status === 'played' ? `${g.home_goals}-${g.away_goals}` : 'vs'} ${g.away}`}>
                  {hhmm(g.at)}{g.status === 'played' ? ' ✓' : ''}
                </small>
              ))}
            </div>
          )
        })}
      </div>
      <ul className="cal-legend" aria-label="Leyenda de jornadas">
        {cal.matchdays.map((m) => (
          <li key={m.number}><i style={{ background: dayColor(m.number) }} /> J{m.number} <small className="muted">{new Date(m.starts_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</small></li>
        ))}
      </ul>
      <p className="muted">Las barras de color marcan los días que dura cada jornada; las horas son las de cada partido.</p>
    </aside>
  )
}
