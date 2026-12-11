import { useEffect, useState, type FormEvent } from 'react'
import { useOutletContext } from 'react-router-dom'
import { formatMoney, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import type { Ctx } from '../squad/LeaguePage'
import type { TCard, Trade } from './useTrades'

const STATUS: Record<Trade['status'], string> = { pending: 'Pendiente', accepted: 'Aceptado', rejected: 'Rechazado', cancelled: 'Retirado o anulado', expired: 'Caducado' }

function Mini({ c }: { c: TCard }) {
  return (
    <li className="mini-card" style={{ borderColor: c.rarity_color }}>
      {c.image_url ? <img src={c.image_url} alt="" loading="lazy" /> : <span className="mini-ph">{c.name[0]}</span>}
      <span><strong>{c.name}</strong><small>{c.position} · {c.rarity_name} · {formatMoney(c.value)}</small></span>
    </li>
  )
}

function TradeRow({ t, onDone }: { t: Trade; onDone: () => void }) {
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const incoming = t.direction === 'in'
  async function call(fn: string, args: Record<string, unknown>) {
    setBusy(true); setMsg('')
    try {
      const r = await rpc<{ status?: string; ended?: boolean }>(fn, args)
      if (r.ended) setMsg('Esta propuesta ya no es válida (' + STATUS[r.status as Trade['status']]?.toLowerCase() + ').')
      onDone()
    } catch (err) { setMsg(errorMessage(err)) } finally { setBusy(false) }
  }
  // quien propone entrega "give" y recibe "get"; para el receptor es al revés
  const left = incoming ? t.get : t.give, right = incoming ? t.give : t.get
  const cash = incoming ? -t.cash : t.cash   // >0: tú pagas
  return (
    <li className={`panel trade ${t.status}`}>
      <div className="trade-head"><strong>{incoming ? `${t.from_name} te propone` : `Propuesta a ${t.to_name}`}</strong><em className={`badge ${t.status}`}>{STATUS[t.status]}</em></div>
      <div className="trade-body">
        <div><h3>Tú das</h3>{left.length ? <ul className="mini-list">{left.map((c) => <Mini key={c.card_id} c={c} />)}</ul> : <p className="muted">Nada</p>}</div>
        <div><h3>Tú recibes</h3>{right.length ? <ul className="mini-list">{right.map((c) => <Mini key={c.card_id} c={c} />)}</ul> : <p className="muted">Nada</p>}</div>
      </div>
      {cash !== 0 && <p>{cash > 0 ? `Tú pagas ${formatMoney(cash)}` : `Recibes ${formatMoney(-cash)}`}</p>}
      {t.message && <p className="muted">«{t.message}»</p>}
      {msg && <p className="error" role="alert">{msg}</p>}
      {t.status === 'pending' && (
        <div className="toolbar">
          {incoming ? <>
            <button disabled={busy} className="primary" onClick={() => void call('respond_trade', { p_trade: t.id, p_accept: true })}>Aceptar</button>
            <button disabled={busy} onClick={() => void call('respond_trade', { p_trade: t.id, p_accept: false })}>Rechazar</button>
          </> : <button disabled={busy} onClick={() => void call('cancel_trade', { p_trade: t.id })}>Retirar propuesta</button>}
          <span className="muted">Caduca {new Date(t.expires_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</span>
        </div>
      )}
    </li>
  )
}

function Picker({ title, cards, sel, setSel }: { title: string; cards: TCard[] | null; sel: number[]; setSel: (s: number[]) => void }) {
  const [filter, setFilter] = useState('')
  const shown = (cards ?? []).filter((c) => c.name.toLowerCase().includes(filter.toLowerCase()) || c.position.toLowerCase() === filter.toLowerCase())
  return (
    <div>
      <h3>{title} <small className="muted">({sel.length} elegidas)</small></h3>
      <input placeholder="Buscar nombre o posición" value={filter} onChange={(e) => setFilter(e.target.value)} />
      <ul className="mini-list pick">
        {cards === null ? <li className="muted">Cargando…</li> : shown.map((c) => (
          <li key={c.card_id}><label className={`mini-card${sel.includes(c.card_id) ? ' on' : ''}`} style={{ borderColor: c.rarity_color }}>
            <input type="checkbox" checked={sel.includes(c.card_id)} onChange={(e) => setSel(e.target.checked ? [...sel, c.card_id] : sel.filter((x) => x !== c.card_id))} />
            <span><strong>{c.name}</strong><small>{c.position} · nv {c.level} · {formatMoney(c.value)}</small></span>
          </label></li>
        ))}
      </ul>
    </div>
  )
}

function NewTrade({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const { d } = useOutletContext<Ctx>()
  const rivals = d.members.filter((m) => !m.is_me)
  const [to, setTo] = useState(rivals[0]?.squad_id ?? '')
  const [mine, setMine] = useState<TCard[] | null>(null)
  const [theirs, setTheirs] = useState<TCard[] | null>(null)
  const [give, setGive] = useState<number[]>([]); const [get, setGet] = useState<number[]>([])
  const [cash, setCash] = useState(''); const [dir, setDir] = useState<'pay' | 'get'>('pay'); const [note, setNote] = useState('')
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false)
  useEffect(() => { rpc<TCard[]>('league_roster', { p_league: d.league.id, p_squad: d.my_squad }).then(setMine).catch((e) => setError(errorMessage(e))) }, [d.league.id, d.my_squad])
  useEffect(() => { if (!to) return; setTheirs(null); setGet([]); rpc<TCard[]>('league_roster', { p_league: d.league.id, p_squad: to }).then(setTheirs).catch((e) => setError(errorMessage(e))) }, [d.league.id, to])
  async function send(e: FormEvent) {
    e.preventDefault(); setBusy(true); setError('')
    const n = Math.round(Number(cash) || 0)
    try {
      await rpc('propose_trade', { p_league: d.league.id, p_to_squad: to, p_give: give, p_get: get, p_cash: dir === 'pay' ? n : -n, p_message: note })
      onDone(); onClose()
    } catch (err) { setError(errorMessage(err)); setBusy(false) }
  }
  if (!rivals.length) return <Popup title="Nueva propuesta" onClose={onClose}><p className="muted">Todavía no hay otros equipos en la liga. Invita a alguien con el código.</p></Popup>
  return (
    <Popup title="Nueva propuesta de intercambio" wide onClose={onClose}>
      <form onSubmit={send}>
        {error && <p className="error" role="alert">{error}</p>}
        <label>Proponer a <select value={to} onChange={(e) => setTo(e.target.value)}>{rivals.map((m) => <option key={m.squad_id} value={m.squad_id}>{m.squad_name} ({m.player})</option>)}</select></label>
        <div className="trade-body">
          <Picker title="Tú das" cards={mine} sel={give} setSel={setGive} />
          <Picker title="Tú recibes" cards={theirs} sel={get} setSel={setGet} />
        </div>
        <div className="stat-grid">
          <label>Dinero (opcional)<input type="number" min={0} step={10000} value={cash} onChange={(e) => setCash(e.target.value)} /></label>
          <label>Sentido<select value={dir} onChange={(e) => setDir(e.target.value as 'pay' | 'get')}><option value="pay">Yo pago</option><option value="get">Me pagan</option></select></label>
        </div>
        <label>Mensaje (opcional)<input value={note} maxLength={140} onChange={(e) => setNote(e.target.value)} /></label>
        <button disabled={busy || (!give.length && !get.length && !Number(cash))}>Enviar propuesta</button>
      </form>
    </Popup>
  )
}

export function TradesPage() {
  const { d, trades } = useOutletContext<Ctx>()
  const [open, setOpen] = useState(false)
  if (!d.my_squad) return <p className="muted">Crea tu equipo para poder intercambiar.</p>
  const pending = trades.list.filter((t) => t.status === 'pending')
  const history = trades.list.filter((t) => t.status !== 'pending')
  return (
    <>
      <p className="muted">Cartas (con su nivel y técnicas) y dinero entre jugadores de esta liga. Cada propuesta caduca a las 72 horas y se valida de nuevo al aceptarla.</p>
      <button type="button" className="primary" onClick={() => setOpen(true)}>Nueva propuesta</button>
      {open && <NewTrade onClose={() => setOpen(false)} onDone={trades.reload} />}
      <h2>Pendientes</h2>
      {pending.length === 0 ? <p className="muted">No tienes propuestas pendientes.</p> : <ul className="list">{pending.map((t) => <TradeRow key={t.id} t={t} onDone={trades.reload} />)}</ul>}
      {history.length > 0 && <><h2>Historial (14 días)</h2><ul className="list">{history.map((t) => <TradeRow key={t.id} t={t} onDone={trades.reload} />)}</ul></>}
    </>
  )
}
