import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import { useLive } from '../../lib/live'
import { CardPicker, type PickedCard } from './CardPicker'

type L = {
  id: string; name: string; status: string; season_status: string; created_at: string; owner: string | null
  members: { squad_id: string; squad_name: string; player: string; budget: number }[]; matchdays_total: number; matchdays_played: number
}
const SEASON: Record<string, string> = { not_started: 'sin empezar', running: 'en curso', finished: 'terminada' }

export function AdminLeagues() {
  const [list, setList] = useState<L[] | null>(null)
  const [msg, setMsg] = useState('')
  const [money, setMoney] = useState<{ squad: string; name: string } | null>(null)
  const [level, setLevel] = useState<string | null>(null)
  const load = useCallback(() => { rpc<L[]>('admin_leagues').then(setList).catch((e) => setMsg(errorMessage(e))) }, [])
  useEffect(load, [load])
  useLive('admin-ligas', [{ table: 'league_events' }], load)
  async function act(fn: string, args: Record<string, unknown>, ok: string) {
    setMsg('')
    try { await rpc(fn, args); setMsg(ok); load() } catch (e) { setMsg(errorMessage(e)) }
  }
  return (
    <>
      {msg && <p role="status">{msg}</p>}
      {list?.length === 0 && <p className="muted">No hay ligas.</p>}
      <ul className="list">{list?.map((l) => (
        <li key={l.id} className="panel">
          <div className="card-row">
            <div><strong>{l.name}</strong> <em className="badge">{l.status === 'open' ? 'Abierta' : 'Cerrada'}</em> <em className="badge">Temporada {SEASON[l.season_status]}</em>
              <div className="muted">Creada por {l.owner ?? '—'} · {l.members.length} equipos · jornadas {l.matchdays_played}/{l.matchdays_total}</div></div>
            <Link className="button" to={`/liga/${l.id}`}>Abrir</Link>
          </div>
          <ul className="list">{l.members.map((m) => (
            <li key={m.squad_id} className="card-row"><span>{m.squad_name} <small className="muted">({m.player}) · {formatMoney(m.budget)}</small></span>
              <button type="button" onClick={() => setMoney({ squad: m.squad_id, name: m.squad_name })}>Ajustar dinero</button></li>
          ))}</ul>
          <div className="toolbar">
            <button type="button" onClick={() => setLevel(l.id)}>Nivel de una carta</button>
            {l.season_status !== 'not_started' && <button type="button" onClick={() => { if (confirm('¿Reiniciar la temporada? Se borran jornadas, partidos y puntos; se conservan equipos, dinero, niveles y técnicas.')) void act('admin_reset_season', { p_league: l.id }, 'Temporada reiniciada.') }}>Reiniciar temporada</button>}
            <button type="button" onClick={() => { if (confirm(`¿Borrar la liga «${l.name}» con todo lo suyo? No se puede deshacer.`)) void act('admin_delete_league', { p_league: l.id }, 'Liga borrada.') }}>Borrar liga</button>
          </div>
        </li>
      ))}</ul>
      {money && <MoneyPopup {...money} onClose={() => setMoney(null)} onDone={(t) => { setMsg(t); setMoney(null); load() }} />}
      {level && <LevelPopup league={level} onClose={() => setLevel(null)} onDone={(t) => { setMsg(t); setLevel(null) }} />}
    </>
  )
}

function MoneyPopup({ squad, name, onClose, onDone }: { squad: string; name: string; onClose: () => void; onDone: (t: string) => void }) {
  const [amount, setAmount] = useState(''); const [note, setNote] = useState(''); const [err, setErr] = useState('')
  async function go(e: FormEvent) {
    e.preventDefault(); setErr('')
    try { await rpc('admin_adjust_budget', { p_squad: squad, p_amount: Math.round(Number(amount)), p_note: note }); onDone('Dinero ajustado.') } catch (x) { setErr(errorMessage(x)) }
  }
  return (
    <Popup title={`Ajustar dinero de ${name}`} onClose={onClose}>
      <form onSubmit={go}>
        {err && <p className="error" role="alert">{err}</p>}
        <label>Importe (negativo para quitar)<input type="number" step={10000} value={amount} onChange={(e) => setAmount(e.target.value)} required /></label>
        <label>Motivo (opcional)<input value={note} maxLength={80} onChange={(e) => setNote(e.target.value)} /></label>
        <button>Aplicar</button>
      </form>
    </Popup>
  )
}

function LevelPopup({ league, onClose, onDone }: { league: string; onClose: () => void; onDone: (t: string) => void }) {
  const [card, setCard] = useState<PickedCard | null>(null); const [lv, setLv] = useState('1'); const [xp, setXp] = useState('0'); const [err, setErr] = useState('')
  async function go(e: FormEvent) {
    e.preventDefault(); setErr('')
    try { await rpc('admin_set_card_level', { p_league: league, p_card: card!.id, p_level: Number(lv), p_xp: Number(xp) }); onDone('Nivel cambiado.') } catch (x) { setErr(errorMessage(x)) }
  }
  return (
    <Popup title="Nivel de una carta en esta liga" onClose={onClose}>
      <form onSubmit={go}>
        <p className="muted">Sirve para cartas con dueño y para cartas libres (quedan guardadas en la liga).</p>
        {err && <p className="error" role="alert">{err}</p>}
        <CardPicker label="Carta" value={card} onChange={setCard} />
        <label>Nivel (1–99)<input type="number" min={1} max={99} value={lv} onChange={(e) => setLv(e.target.value)} required /></label>
        <label>Experiencia<input type="number" min={0} value={xp} onChange={(e) => setXp(e.target.value)} required /></label>
        <button>Aplicar</button>
      </form>
    </Popup>
  )
}
