import { useEffect, useMemo, useRef, useState } from 'react'

export type VEvent = { seq: number; minute: number; type: string; side: string | null; card_id: number | null; card2_id: number | null; text: string; technique?: string | null }
export type VPlayer = { card_id: number; name: string; side: string; position: string }
type Props = { home: string; away: string; players: VPlayer[]; events: VEvent[] }

const W = 320, H = 180
const DUR: Record<string, number> = { kickoff: 1600, pass: 900, dribble: 1000, recovery: 1000, foul: 1100, yellow: 1300, red: 1500, shot: 1200, save: 1300, miss: 1200, goal: 3400, halftime: 2000, fulltime: 2800 }
const SPEEDS = [1, 2, 4, 8]
const ROW_X: Record<string, number> = { POR: 0.05, DEF: 0.2, MED: 0.38, DEL: 0.56 }

const hue = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h }
const kit = (name: string, away: boolean, other: string) => {
  let h = hue(name); if (away && Math.abs(h - hue(other)) < 60) h = (h + 150) % 360
  return `hsl(${h} 70% ${away ? 62 : 48}%)`
}

type Pos = { x: number; y: number }
type Prepared = { pos: Map<number, Pos & { side: string; position: string; name: string }>; start: number[]; total: number; ballFrom: Pos[]; ballTo: Pos[] }

function prepare(players: VPlayer[], events: VEvent[]): Prepared {
  const pos = new Map<number, Pos & { side: string; position: string; name: string }>()
  for (const side of ['home', 'away']) {
    for (const p of ['POR', 'DEF', 'MED', 'DEL']) {
      const group = players.filter((x) => x.side === side && x.position === p)
      group.forEach((pl, i) => {
        const fx = ROW_X[p]
        pos.set(pl.card_id, { x: side === 'home' ? fx : 1 - fx, y: (i + 1) / (group.length + 1), side, position: p, name: pl.name })
      })
    }
  }
  const start: number[] = []; let t = 0
  for (const e of events) { start.push(t); t += DUR[e.type] ?? 1000 }
  const ballFrom: Pos[] = [], ballTo: Pos[] = []
  let prev: Pos = { x: 0.5, y: 0.5 }
  for (const e of events) {
    const actor = e.card_id != null ? pos.get(e.card_id) : undefined
    const dir = e.side === 'home' ? 1 : 0                          // hacia qué portería ataca quien actúa
    const jitter = ((e.seq * 37) % 100) / 100 - 0.5
    let to: Pos
    if (e.type === 'kickoff' || e.type === 'halftime' || e.type === 'fulltime') to = { x: 0.5, y: 0.5 }
    else if (e.type === 'shot') to = { x: dir, y: 0.5 + jitter * 0.2 }
    else if (e.type === 'goal') to = { x: dir === 1 ? 1.02 : -0.02, y: 0.5 + jitter * 0.16 }
    else if (e.type === 'miss') to = { x: dir === 1 ? 1.05 : -0.05, y: 0.5 + (jitter > 0 ? 0.3 : -0.3) }
    else to = actor ? { x: actor.x, y: actor.y } : prev
    ballFrom.push(prev); ballTo.push(to); prev = to
  }
  return { pos, start, total: t, ballFrom, ballTo }
}

const ease = (p: number) => 1 - (1 - p) * (1 - p)
const lerp = (a: number, b: number, p: number) => a + (b - a) * p

function drawSprite(ctx: CanvasRenderingContext2D, x: number, y: number, color: string, gk: boolean, frame: number, jump: number) {
  const px = Math.round(x) - 3, py = Math.round(y) - 9 - jump
  ctx.fillStyle = '#0006'; ctx.fillRect(px + 1, py + 10 + jump, 5, 1)
  ctx.fillStyle = '#f1c9a0'; ctx.fillRect(px + 2, py, 3, 3)                       // cabeza
  ctx.fillStyle = '#2b1b12'; ctx.fillRect(px + 2, py, 3, 1)                       // pelo
  ctx.fillStyle = gk ? '#f2d03b' : color; ctx.fillRect(px + 1, py + 3, 5, 4)      // camiseta
  ctx.fillStyle = '#f1c9a0'; ctx.fillRect(px, py + 3, 1, 3); ctx.fillRect(px + 6, py + 3, 1, 3)  // brazos
  ctx.fillStyle = '#1b2a4a'; ctx.fillRect(px + 1, py + 7, 5, 1)                   // pantalón
  ctx.fillStyle = '#f1c9a0'
  if (frame === 0) { ctx.fillRect(px + 1, py + 8, 2, 2); ctx.fillRect(px + 4, py + 8, 2, 2) }
  else { ctx.fillRect(px + 1, py + 8, 2, 1); ctx.fillRect(px + 4, py + 9, 2, 1) }
  ctx.fillStyle = '#111'; ctx.fillRect(px + 1, py + 10, 2, 1); ctx.fillRect(px + 4, py + 10, 2, 1)   // botas
}

function drawField(ctx: CanvasRenderingContext2D) {
  for (let i = 0; i < 10; i++) { ctx.fillStyle = i % 2 ? '#2f8a3a' : '#35953f'; ctx.fillRect((W * i) / 10, 0, W / 10 + 1, H) }
  ctx.strokeStyle = '#e8f5e8'; ctx.lineWidth = 1
  ctx.strokeRect(6.5, 6.5, W - 13, H - 13)
  ctx.beginPath(); ctx.moveTo(W / 2 + 0.5, 6); ctx.lineTo(W / 2 + 0.5, H - 6); ctx.stroke()
  ctx.beginPath(); ctx.arc(W / 2, H / 2, 20, 0, Math.PI * 2); ctx.stroke()
  ctx.strokeRect(6.5, H / 2 - 32.5, 38, 65); ctx.strokeRect(W - 44.5, H / 2 - 32.5, 38, 65)
  ctx.strokeRect(6.5, H / 2 - 15.5, 14, 31); ctx.strokeRect(W - 20.5, H / 2 - 15.5, 14, 31)
  ctx.fillStyle = '#ffffffcc'; ctx.fillRect(1, H / 2 - 12, 5, 24); ctx.fillRect(W - 6, H / 2 - 12, 5, 24)   // porterías
}

/** Visor 2D pixel art: reproduce exactamente los eventos guardados del partido (nada aleatorio desconectado del resultado). */
export function MatchViewer({ home, away, players, events }: Props) {
  const prep = useMemo(() => prepare(players, events), [players, events])
  const ref = useRef<HTMLCanvasElement>(null)
  const tRef = useRef(0)
  const speedRef = useRef(2)
  const playRef = useRef(true)
  const [idx, setIdx] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(2)
  const colors = useMemo(() => ({ home: kit(home, false, away), away: kit(away, true, home) }), [home, away])

  const find = (t: number) => { let i = 0; while (i + 1 < prep.start.length && prep.start[i + 1] <= t) i++; return i }
  const e = events[idx]
  const score = useMemo(() => {
    let h = 0, a = 0
    for (let i = 0; i <= idx; i++) if (events[i]?.type === 'goal') { if (events[i].side === 'home') h++; else a++ }
    return { h, a }
  }, [events, idx])
  const minute = (() => { const nx = events[idx + 1]; return e ? Math.min(90, e.minute) + (nx ? 0 : 0) : 0 })()

  useEffect(() => { speedRef.current = speed }, [speed])
  useEffect(() => { playRef.current = playing }, [playing])

  useEffect(() => {
    const cv = ref.current; if (!cv || !events.length) return
    const ctx = cv.getContext('2d'); if (!ctx) return
    ctx.imageSmoothingEnabled = false
    let raf = 0, last = performance.now(), lastIdx = -1
    const frame = (now: number) => {
      const dt = now - last; last = now
      if (playRef.current) {
        tRef.current = Math.min(prep.total - 1, tRef.current + dt * speedRef.current)
        if (tRef.current >= prep.total - 1) { playRef.current = false; setPlaying(false) }
      }
      const t = tRef.current, i = find(t), ev = events[i]
      if (i !== lastIdx) { lastIdx = i; setIdx(i) }
      const p = Math.min(1, (t - prep.start[i]) / (DUR[ev.type] ?? 1000))
      // balón
      const from = prep.ballFrom[i], to = prep.ballTo[i]
      let bp = p
      if (ev.type === 'shot' && ev.card_id != null) { const s = prep.pos.get(ev.card_id); if (s && p < 0.3) { bp = 0 ; from.x = s.x; from.y = s.y } else bp = (p - 0.3) / 0.7 }
      const ball = { x: lerp(from.x, to.x, ease(Math.max(0, Math.min(1, bp)))), y: lerp(from.y, to.y, ease(Math.max(0, Math.min(1, bp)))) }
      drawField(ctx)
      const moving = p < 1 && playRef.current
      const fr = moving ? Math.floor(now / 140) % 2 : 0
      const list = [...prep.pos.entries()].map(([id, pl]) => {
        const k = id === ev.card_id ? 0.55 : 0.1
        return { id, pl, x: (pl.x + (ball.x - pl.x) * k) * (W - 24) + 12, y: (pl.y + (ball.y - pl.y) * k) * (H - 24) + 12 }
      }).sort((a, b) => a.y - b.y)
      for (const o of list) {
        const jump = ev.type === 'goal' && o.id === ev.card_id ? Math.abs(Math.sin(now / 120)) * 5 : 0
        drawSprite(ctx, o.x, o.y, o.pl.side === 'home' ? colors.home : colors.away, o.pl.position === 'POR', fr, jump)
      }
      // balón
      const bx = ball.x * (W - 24) + 12, by = ball.y * (H - 24) + 12
      ctx.fillStyle = '#0005'; ctx.fillRect(Math.round(bx) - 1, Math.round(by) + 1, 4, 1)
      ctx.fillStyle = '#fff'; ctx.fillRect(Math.round(bx) - 1, Math.round(by) - 2, 3, 3); ctx.fillStyle = '#222'; ctx.fillRect(Math.round(bx), Math.round(by) - 1, 1, 1)
      // protagonista del evento
      const actor = ev.card_id != null ? list.find((o) => o.id === ev.card_id) : undefined
      if (actor) {
        ctx.font = '8px monospace'; ctx.textAlign = 'center'
        const w = ctx.measureText(actor.pl.name).width + 4
        ctx.fillStyle = '#000a'; ctx.fillRect(Math.round(actor.x - w / 2), Math.round(actor.y - 24), Math.round(w), 9)
        ctx.fillStyle = '#fff'; ctx.fillText(actor.pl.name, Math.round(actor.x), Math.round(actor.y - 16))
        if (ev.type === 'yellow' || ev.type === 'red') { ctx.fillStyle = ev.type === 'yellow' ? '#ffd42a' : '#e23b3b'; ctx.fillRect(Math.round(actor.x) + 6, Math.round(actor.y) - 22, 5, 7) }
        if (ev.type === 'foul') { ctx.fillStyle = '#fff'; ctx.fillText('¡PIII!', Math.round(actor.x), Math.round(actor.y) - 28) }
      }
      if (ev.type === 'goal') {
        ctx.textAlign = 'center'; ctx.font = 'bold 22px monospace'
        ctx.fillStyle = Math.floor(now / 150) % 2 ? '#ffd42a' : '#fff'; ctx.fillText('¡GOL!', W / 2, H / 2 - 18)
        for (let c = 0; c < 36; c++) { const x = (c * 53) % W, y = ((c * 29 + now / 12) % H); ctx.fillStyle = ['#ffd42a', '#e23b3b', '#3bc6e2', '#fff'][c % 4]; ctx.fillRect(x, y, 2, 2) }
      }
      if (ev.type === 'halftime' || ev.type === 'fulltime') {
        ctx.textAlign = 'center'; ctx.font = 'bold 14px monospace'; ctx.fillStyle = '#000b'; ctx.fillRect(W / 2 - 70, H / 2 - 14, 140, 22)
        ctx.fillStyle = '#fff'; ctx.fillText(ev.type === 'halftime' ? 'DESCANSO' : 'FINAL', W / 2, H / 2 + 2)
      }
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prep, events, colors])

  function seek(i: number) { tRef.current = prep.start[i]; setIdx(i) }
  function restart() { tRef.current = 0; playRef.current = true; setPlaying(true); setIdx(0) }
  function skip() { tRef.current = prep.total - 1; playRef.current = false; setPlaying(false); setIdx(events.length - 1) }
  const key = events.filter((x, i) => i <= idx && ['goal', 'yellow', 'red', 'save', 'halftime', 'fulltime', 'kickoff'].includes(x.type))

  return (
    <div className="viewer">
      <div className="scoreboard" aria-live="polite">
        <span className="team"><i style={{ background: colors.home }} />{home}</span>
        <strong className="score">{score.h} - {score.a}</strong>
        <span className="team"><i style={{ background: colors.away }} />{away}</span>
        <span className="clock">{String(minute).padStart(2, '0')}'</span>
      </div>
      <canvas ref={ref} width={W} height={H} className="pitch-canvas" aria-label="Campo del partido" />
      <p className="narration" role="status">{e ? `${e.minute}' ${e.text}` : ''}</p>
      <div className="toolbar">
        <button type="button" onClick={() => { if (!playing && tRef.current >= prep.total - 1) restart(); else setPlaying(!playing) }}>{playing ? '⏸ Pausa' : '▶ Reproducir'}</button>
        {SPEEDS.map((s) => <button key={s} type="button" className={speed === s ? 'primary' : ''} onClick={() => setSpeed(s)}>×{s}</button>)}
        <button type="button" onClick={restart}>↺ Empezar</button>
        <button type="button" onClick={skip}>⏭ Omitir</button>
      </div>
      <h3>Eventos importantes</h3>
      <ol className="events">{key.map((x) => <li key={x.seq} className={`ev ${x.type}`}><button type="button" className="link" onClick={() => seek(x.seq - 1)}><span className="min">{x.minute}'</span> {x.text}</button></li>)}</ol>
    </div>
  )
}
