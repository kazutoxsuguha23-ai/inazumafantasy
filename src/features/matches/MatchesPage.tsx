import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'
import { rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import { useNow, clock } from '../market/useMarket'
import type { Ctx } from '../squad/LeaguePage'
import { MatchViewer } from './MatchViewer'
import { Calendar } from './Calendar'
import { useAuth } from '../auth/AuthProvider'
import { supabase } from '../../lib/supabase'

type Day = { number: number; status: 'scheduled' | 'running' | 'played'; scheduled_at: string; played_at: string | null; matches: number; matches_played: number; my_points: number | null }
type Overview = { season_status: 'not_started' | 'running' | 'finished'; matchdays: Day[] }
type Detail = {
  number: number
  matches: { id: string; home: string; away: string; status: 'scheduled' | 'played'; scheduled_at: string; home_goals: number | null; away_goals: number | null }[]
  scores: { squad_id: string; squad_name: string; is_me: boolean; points: number }[]
  mine: { match_id: string; card_id: number; name: string; position: string; slot_position: string; points: number; breakdown: Record<string, number> }[]
}
type Match = {
  home: string; away: string; home_goals: number; away_goals: number; home_formation: string; away_formation: string
  events: { seq: number; minute: number; type: string; side: string | null; card_id: number | null; card2_id: number | null; text: string; technique: string | null }[]
  players: { card_id: number; name: string; side: string; position: string; goals: number; assists: number; saves: number; shots: number; recoveries: number; key_passes: number; fouls: number; yellow: number; red: number }[]
}
const ICON: Record<string, string> = { kickoff: '🏁', pass: '👟', dribble: '💨', recovery: '🛡️', shot: '🎯', save: '🧤', miss: '❌', goal: '⚽', foul: '🚫', yellow: '🟨', red: '🟥', halftime: '⏸️', fulltime: '🏁' }
const LABEL: Record<string, string> = { appearance: 'Jugar', goals: 'Goles', assists: 'Asistencias', saves: 'Paradas', recoveries: 'Recuperaciones', key_passes: 'Pases clave', clean_sheet: 'Portería a cero', conceded: 'Goles encajados', yellow: 'Amarillas', red: 'Rojas', win: 'Victoria', out_of_position: 'Fuera de posición' }
const r1 = (n: number) => Math.round(n * 10) / 10

function MatchPopup({ id, onClose }: { id: string; onClose: () => void }) {
  const [m, setM] = useState<Match | null>(null)
  const [err, setErr] = useState('')
  const [tab, setTab] = useState<'viewer' | 'data'>('viewer')
  useEffect(() => { rpc<Match>('match_detail', { p_match: id }).then(setM).catch((e) => setErr(errorMessage(e))) }, [id])
  return (
    <Popup title={m ? `${m.home} ${m.home_goals} - ${m.away_goals} ${m.away}` : 'Partido'} wide onClose={onClose}>
      {err && <p className="error" role="alert">{err}</p>}
      {m && <div className="toolbar"><button type="button" className={tab === 'viewer' ? 'primary' : ''} onClick={() => setTab('viewer')}>Visor 2D</button><button type="button" className={tab === 'data' ? 'primary' : ''} onClick={() => setTab('data')}>Eventos y estadísticas</button></div>}
      {m && tab === 'viewer' && <MatchViewer home={m.home} away={m.away} players={m.players} events={m.events} />}
      {m && tab === 'data' && <>
        <p className="muted">Formaciones: {m.home_formation} · {m.away_formation}. Cada línea es un evento guardado del partido (el visor 2D de la Fase 8 los reproducirá).</p>
        <h3>Eventos</h3>
        <ol className="events">{m.events.map((e) => <li key={e.seq} className={`ev ${e.type}`}><span className="min">{e.minute}'</span> <span>{ICON[e.type]}</span> {e.text}</li>)}</ol>
        <h3>Estadísticas</h3>
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Jugador</th><th>Pos</th><th>G</th><th>A</th><th>Par</th><th>Rec</th><th>Pas.cl</th><th>Dis</th><th>TA/TR</th></tr></thead>
          <tbody>{m.players.map((p) => <tr key={p.card_id}><td>{p.name} <small className="muted">({p.side === 'home' ? m.home : m.away})</small></td><td>{p.position}</td><td>{p.goals}</td><td>{p.assists}</td><td>{p.saves}</td><td>{p.recoveries}</td><td>{p.key_passes}</td><td>{p.shots}</td><td>{p.yellow}/{p.red}</td></tr>)}</tbody>
        </table></div>
      </>}
    </Popup>
  )
}

function DayDetail({ league, number, isAdmin, onChange, version }: { league: string; number: number; isAdmin: boolean; onChange: () => void; version: number }) {
  const [d, setD] = useState<Detail | null>(null)
  const [tick, setTick] = useState(0)
  const [err, setErr] = useState('')
  const [match, setMatch] = useState<string | null>(null)
  useEffect(() => { rpc<Detail>('matchday_detail', { p_league: league, p_number: number }).then(setD).catch((e) => setErr(errorMessage(e))) }, [league, number, tick, version])
  async function playNow(id: string) { try { await rpc('admin_play_match', { p_match: id }); setTick((x) => x + 1); onChange() } catch (e) { setErr(errorMessage(e)) } }
  if (err) return <p className="error" role="alert">{err}</p>
  if (!d) return <p>Cargando…</p>
  return (
    <div className="panel">
      <h3>Partidos de la jornada {d.number}</h3>
      <ul className="list">{d.matches.map((m) => (
        <li key={m.id} className="card-row">
          {m.status === 'played'
            ? <><span>{m.home} <strong>{m.home_goals} - {m.away_goals}</strong> {m.away}</span><button type="button" onClick={() => setMatch(m.id)}>Ver partido</button></>
            : <><span>{m.home} <strong>vs</strong> {m.away} <small className="muted">· se juega a las {new Date(m.scheduled_at).toLocaleString('es-ES', { weekday: 'short', hour: '2-digit', minute: '2-digit' })}</small></span>
                {isAdmin && <button type="button" onClick={() => void playNow(m.id)}>Jugar ahora</button>}</>}
        </li>
      ))}</ul>
      <h3>Puntos de la jornada</h3>
      <ul className="list">{d.scores.map((s) => <li key={s.squad_id} className={s.is_me ? 'me' : ''}>{s.squad_name}{s.is_me && ' (tú)'}: <strong>{r1(s.points)}</strong></li>)}</ul>
      <h3>Tus jugadores que puntuaron (hasta ahora)</h3>
      {d.mine.length === 0 ? <p className="muted">Ninguno de tus titulares jugó en esta jornada.</p> : (
        <div className="table-wrap"><table className="table">
          <thead><tr><th>Jugador</th><th>Puntos</th><th>Detalle</th></tr></thead>
          <tbody>{d.mine.map((p) => (
            <tr key={p.match_id + p.card_id}><td>{p.name} <small className="muted">{p.position}{p.slot_position !== p.position ? ` en ${p.slot_position}` : ''}</small></td><td><strong>{r1(p.points)}</strong></td>
              <td>{Object.entries(p.breakdown).filter(([, v]) => Number(v) !== 0).map(([k, v]) => `${LABEL[k] ?? k} ${Number(v) > 0 ? '+' : ''}${r1(Number(v))}`).join(' · ')}</td></tr>
          ))}</tbody>
        </table></div>
      )}
      {match && <MatchPopup id={match} onClose={() => setMatch(null)} />}
    </div>
  )
}

export function MatchesPage() {
  const { d } = useOutletContext<Ctx>()
  const now = useNow()
  const { profile } = useAuth()
  const isAdmin = profile?.role === 'admin'
  const [o, setO] = useState<Overview | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [version, setVersion] = useState(0)
  const [live, setLive] = useState(false)
  const load = useCallback(() => { if (d.my_squad) rpc<Overview>('league_matchdays', { p_league: d.league.id }).then(setO).catch((e) => setMsg(errorMessage(e))) }, [d.league.id, d.my_squad])
  useEffect(load, [load])
  // Tiempo real: cuando cambia algo de la liga (jornada abierta, partido jugado…) se actualiza para todos sin recargar.
  useEffect(() => {
    if (!d.my_squad) return
    let timer: ReturnType<typeof setTimeout> | undefined
    const refresh = () => { clearTimeout(timer); timer = setTimeout(() => { load(); setVersion((v) => v + 1) }, 600) }
    const f = { event: '*' as const, schema: 'public', filter: `league_id=eq.${d.league.id}` }
    const ch = supabase.channel(`partidos-${d.league.id}`)
      .on('postgres_changes', { ...f, table: 'matches' }, refresh)
      .on('postgres_changes', { ...f, table: 'matchdays' }, refresh)
      .subscribe((st) => setLive(st === 'SUBSCRIBED'))
    const onVisible = () => { if (document.visibilityState === 'visible') refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', onVisible); void supabase.removeChannel(ch) }
  }, [d.league.id, d.my_squad, load])
  useEffect(() => { if (live || !d.my_squad) return; const t = setInterval(() => { load(); setVersion((v) => v + 1) }, 30000); return () => clearInterval(t) }, [live, d.my_squad, load])
  const due = o?.matchdays.find((x) => x.status === 'scheduled')
  const overdue = due ? new Date(due.scheduled_at).getTime() <= now : false
  // al llegar a cero se vuelve a pedir: el servidor juega la jornada vencida
  useEffect(() => { if (!overdue) return; const t = setTimeout(load, 4000); return () => clearTimeout(t) }, [overdue, due?.number, load])
  if (!d.my_squad) return <p className="muted">Crea tu equipo para ver los partidos.</p>
  if (!o) return <p>{msg || 'Cargando…'}</p>
  const running = o.matchdays.find((x) => x.status === 'running')
  const next = o.matchdays.find((x) => x.status === 'scheduled')
  async function act(fn: string) {
    setBusy(true); setMsg('')
    try { await rpc(fn, { p_league: d.league.id }); load() } catch (err) { setMsg(errorMessage(err)) } finally { setBusy(false) }
  }
  return (
    <div className="matches-layout">
    <div className="matches-main">
      {msg && <p className="error" role="alert">{msg}</p>}
      {o.season_status === 'not_started' && (
        <div className="panel">
          <h2>La temporada no ha empezado</h2>
          <p className="muted">Al empezar se cierran las inscripciones y se crea el calendario ({d.league.cfg.season_matchdays} jornadas, una cada {d.league.cfg.matchday_hours} h). En cada jornada juegan los equipos oficiales de los titulares de la liga; los puntos van para quien los tenga en su alineación titular.</p>
          {d.league.is_owner ? <button className="primary" disabled={busy} onClick={() => void act('league_start_season')}>Empezar temporada</button> : <p>Espera a que el creador de la liga la empiece.</p>}
        </div>
      )}
      {o.season_status === 'running' && running && (
        <div className="panel">
          <h2>Jornada {running.number} en curso</h2>
          <p>{running.matches_played} de {running.matches} partidos jugados. Los partidos se reparten a lo largo de la jornada: cada uno se juega a su hora y puedes verlo cuando termina. Revisa tu alineación: solo puntúan los titulares.</p>
          {isAdmin && <button disabled={busy} onClick={() => void act('admin_finish_matchday')}>Jugar todos los partidos pendientes</button>}
        </div>
      )}
      {o.season_status === 'running' && !running && next && (
        <div className="panel">
          <h2>Próxima jornada: {next.number}</h2>
          <p>Empieza en <strong>{clock(new Date(next.scheduled_at).getTime() - now)}</strong>. Los partidos se irán jugando a lo largo de la jornada.</p>
          {isAdmin && <button disabled={busy} onClick={() => void act('admin_start_matchday')}>Iniciar la jornada ahora</button>}
        </div>
      )}
      {o.season_status === 'finished' && <p className="panel">La temporada ha terminado. Mira la Clasificación para ver al campeón.</p>}
      <h2>Jornadas</h2>
      <ul className="list">{o.matchdays.map((x) => (
        <li key={x.number} className="card-row">
          <div><strong>Jornada {x.number}</strong>
            <div className="muted">{x.status === 'played' ? `${x.matches} partidos · tus puntos: ${r1(Number(x.my_points ?? 0))}` : x.status === 'running' ? `En curso: ${x.matches_played}/${x.matches} partidos · tus puntos: ${r1(Number(x.my_points ?? 0))}` : `Programada: ${new Date(x.scheduled_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`}</div></div>
          {x.status !== 'scheduled' && <button type="button" onClick={() => setSel(sel === x.number ? null : x.number)}>{sel === x.number ? 'Ocultar' : 'Ver'}</button>}
        </li>
      ))}</ul>
      {sel !== null && <DayDetail league={d.league.id} number={sel} isAdmin={isAdmin} onChange={load} version={version} />}
    </div>
    <Calendar league={d.league.id} version={`${version}|${o.matchdays.map((x) => x.status + x.matches_played).join()}`} />
    </div>
  )
}
