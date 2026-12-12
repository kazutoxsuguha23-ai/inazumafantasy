import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { ELEMENTS, POSITIONS, STATS, rpc } from '../../lib/catalog'
import { errorMessage } from '../../lib/errors'
import { Popup } from '../squad/Popup'
import { CardPicker, type PickedCard } from './CardPicker'
import { useFilters } from '../catalog/parts'

type Tech = { id: string; name: string; type: string; is_learnable: boolean }
type Opt = { id: string; name: string }

function TechPicker({ all, sel, setSel }: { all: Tech[]; sel: string[]; setSel: (s: string[]) => void }) {
  const [f, setF] = useState('')
  const shown = useMemo(() => all.filter((t) => t.name.toLowerCase().includes(f.toLowerCase())).slice(0, 40), [all, f])
  return (
    <div>
      <p className="muted">{sel.length} técnicas elegidas{sel.length ? ': ' + sel.map((id) => all.find((t) => t.id === id)?.name ?? id).join(', ') : ''}</p>
      <input placeholder="Buscar técnica" value={f} onChange={(e) => setF(e.target.value)} />
      <ul className="mini-list pick">{shown.map((t) => (
        <li key={t.id}><label className={`mini-card${sel.includes(t.id) ? ' on' : ''}`}>
          <input type="checkbox" checked={sel.includes(t.id)} onChange={(e) => setSel(e.target.checked ? [...sel, t.id] : sel.filter((x) => x !== t.id))} />
          <span><strong>{t.name}</strong><small>{t.type}{t.is_learnable ? '' : ' · no aprendible'}</small></span></label></li>
      ))}</ul>
    </div>
  )
}

function useStatus() {
  const [msg, setMsg] = useState<{ ok: boolean; t: string } | null>(null)
  return { msg, ok: (t: string) => setMsg({ ok: true, t }), fail: (e: unknown) => setMsg({ ok: false, t: errorMessage(e) }),
           view: msg && <p className={msg.ok ? '' : 'error'} role={msg.ok ? 'status' : 'alert'}>{msg.t}</p> }
}

export function AdminCatalog() {
  const [open, setOpen] = useState<'card' | 'team' | 'member' | 'learn' | 'tech' | null>(null)
  const close = () => setOpen(null)
  const filters = useFilters()
  const [techs, setTechs] = useState<Tech[]>([]); const [teams, setTeams] = useState<Opt[]>([]); const [games, setGames] = useState<Opt[]>([])
  const reloadTeams = () => supabase.from('official_teams').select('id, name').eq('is_active', true).order('name').then(({ data }) => setTeams((data ?? []) as Opt[]))
  useEffect(() => {
    supabase.from('techniques').select('id, name, type, is_learnable').order('name').then(({ data }) => setTechs((data ?? []) as Tech[]))
    supabase.from('games').select('code, name').order('sort_order').then(({ data }) => setGames((data ?? []).map((g: { code: string; name: string }) => ({ id: g.code, name: g.name }))))
    void reloadTeams()
  }, [])

  // --- crear carta ---
  const s1 = useStatus()
  const [c, setC] = useState({ name: '', nickname: '', position: 'DEL', element: 'fire', game: 'IE', team: '', image: '', rarity: '', value: '' })
  const [like, setLike] = useState<PickedCard | null>(null)
  const [stats, setStats] = useState<Record<string, string>>(Object.fromEntries(STATS.map(([k]) => [k, '95'])))
  const [learn, setLearn] = useState<string[]>([])
  async function createCard(e: FormEvent) {
    e.preventDefault()
    try {
      const id = await rpc<number>('admin_create_card', {
        p_name: c.name, p_position: c.position, p_element: c.element, p_game: c.game, p_team: c.team || null, p_image: c.image || null,
        p_stats: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, Number(v)])), p_like_card: like?.id ?? null,
        p_nickname: c.nickname || null, p_learn: learn, p_rarity: c.rarity || null, p_value: c.value ? Number(c.value) : null })
      s1.ok(`Carta creada con el número ${id}. Ya está en el fondo libre de todas las ligas.`)
    } catch (x) { s1.fail(x) }
  }

  // --- equipo ---
  const s2 = useStatus(); const [teamName, setTeamName] = useState(''); const [teamImg, setTeamImg] = useState('')
  async function createTeam(e: FormEvent) {
    e.preventDefault()
    try { await rpc('admin_create_team', { p_name: teamName, p_image: teamImg || null }); s2.ok('Equipo creado. Será jugable cuando tenga al menos 11 personajes.'); setTeamName(''); void reloadTeams() } catch (x) { s2.fail(x) }
  }
  const [mTeam, setMTeam] = useState(''); const [mCard, setMCard] = useState<PickedCard | null>(null)
  async function member(add: boolean) {
    try { await rpc('admin_set_team_member', { p_team: mTeam, p_card: mCard!.id, p_member: add }); s2.ok(add ? 'Carta añadida al equipo.' : 'Carta quitada del equipo.') } catch (x) { s2.fail(x) }
  }

  // --- técnicas aprendibles de una carta ---
  const s3 = useStatus(); const [lCard, setLCard] = useState<PickedCard | null>(null); const [lSel, setLSel] = useState<string[]>([])
  async function loadLearn() {
    const { data } = await supabase.from('card_learnsets').select('technique_id').eq('card_id', lCard!.id)
    setLSel((data ?? []).map((r: { technique_id: string }) => r.technique_id)); s3.ok(`Cargadas ${data?.length ?? 0} técnicas.`)
  }
  async function saveLearn() { try { await rpc('admin_set_learnset', { p_card: lCard!.id, p_techniques: lSel }); s3.ok('Técnicas aprendibles guardadas.') } catch (x) { s3.fail(x) } }

  // --- técnica ---
  const s4 = useStatus(); const [tId, setTId] = useState(''); const [tPrice, setTPrice] = useState('')
  async function updTech(patch: Record<string, unknown>) { try { await rpc('admin_update_technique', { p_id: tId, ...patch }); s4.ok('Técnica actualizada.') } catch (x) { s4.fail(x) } }

  return (
    <>
      <p className="muted">Elige qué quieres hacer. Cada opción se abre en una ventana.</p>
      <div className="admin-actions">
        <button type="button" onClick={() => setOpen('card')}><b>Crear carta o versión</b><small>Un personaje nuevo o una versión de uno existente</small></button>
        <button type="button" onClick={() => setOpen('team')}><b>Crear equipo</b><small>Un equipo oficial nuevo</small></button>
        <button type="button" onClick={() => setOpen('member')}><b>Añadir o quitar de un equipo</b><small>Mover una carta entre equipos</small></button>
        <button type="button" onClick={() => setOpen('learn')}><b>Técnicas de una carta</b><small>Qué puede aprender cada personaje</small></button>
        <button type="button" onClick={() => setOpen('tech')}><b>Precio de técnicas</b><small>Precio, disponibilidad y desactivar</small></button>
      </div>
      {open === 'card' && <Popup title="Crear carta o versión de un personaje" wide onClose={close}>
      <form onSubmit={createCard}>
        <p className="muted">Para una versión nueva de un personaje que ya existe (por ejemplo «Axel Blaze de Raimon 2»), elige abajo otra carta de ese personaje. La carta nueva entra en el fondo libre de todas las ligas.</p>
        {s1.view}
        <div className="form-grid">
          <label>Nombre<input value={c.name} onChange={(e) => setC({ ...c, name: e.target.value })} required minLength={2} /></label>
          <label>Apodo (opcional)<input value={c.nickname} onChange={(e) => setC({ ...c, nickname: e.target.value })} /></label>
          <label>Posición<select value={c.position} onChange={(e) => setC({ ...c, position: e.target.value })}>{Object.entries(POSITIONS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Elemento<select value={c.element} onChange={(e) => setC({ ...c, element: e.target.value })}>{Object.entries(ELEMENTS).filter(([k]) => k !== 'void').map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Juego<select value={c.game} onChange={(e) => setC({ ...c, game: e.target.value })}>{games.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>
          <label>Equipo oficial<select value={c.team} onChange={(e) => setC({ ...c, team: e.target.value })}><option value="">(sin equipo)</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <CardPicker label="Es una versión de… (opcional)" value={like} onChange={setLike} optional />
          <label>URL de la imagen<input value={c.image} onChange={(e) => setC({ ...c, image: e.target.value })} placeholder="https://…" /></label>
          <label>Rareza<select value={c.rarity} onChange={(e) => setC({ ...c, rarity: e.target.value })}><option value="">Automática según sus estadísticas</option>{filters?.rarities.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></label>
          <label>Valor (opcional)<input type="number" value={c.value} onChange={(e) => setC({ ...c, value: e.target.value })} /></label>
        </div>
        <h3>Estadísticas</h3>
        <div className="stat-grid">{STATS.map(([k, l]) => <label key={k}>{l}<input type="number" min={1} max={999} value={stats[k]} onChange={(e) => setStats({ ...stats, [k]: e.target.value })} required /></label>)}</div>
        <h3>Técnicas que puede aprender</h3>
        <TechPicker all={techs} sel={learn} setSel={setLearn} />
        <button className="primary">Crear carta</button>
      </form></Popup>}

      {open === 'team' && <Popup title="Crear equipo oficial" onClose={close}>
        {s2.view}
        <form onSubmit={createTeam}>
          <label>Nombre del equipo nuevo<input value={teamName} onChange={(e) => setTeamName(e.target.value)} required minLength={2} /></label>
          <label>URL del escudo (opcional)<input value={teamImg} onChange={(e) => setTeamImg(e.target.value)} /></label>
          <button className="primary">Crear equipo</button>
        </form></Popup>}
      {open === 'member' && <Popup title="Añadir o quitar una carta de un equipo" onClose={close}>
        {s2.view}
        <div className="form-grid">
          <label>Equipo<select value={mTeam} onChange={(e) => setMTeam(e.target.value)}><option value="">Elige…</option>{teams.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <CardPicker label="Carta" value={mCard} onChange={setMCard} />
        </div>
        <div className="toolbar"><button disabled={!mTeam || !mCard} onClick={() => void member(true)}>Añadir</button><button disabled={!mTeam || !mCard} onClick={() => void member(false)}>Quitar</button></div>
      </Popup>}

      {open === 'learn' && <Popup title="Técnicas que puede aprender una carta" wide onClose={close}>
        {s3.view}
        <div className="toolbar"><CardPicker label="Carta" value={lCard} onChange={(c) => { setLCard(c); setLSel([]) }} />
          <button disabled={!lCard} onClick={() => void loadLearn()}>Cargar</button><button className="primary" disabled={!lCard} onClick={() => void saveLearn()}>Guardar</button></div>
        <TechPicker all={techs} sel={lSel} setSel={setLSel} />
      </Popup>}

      {open === 'tech' && <Popup title="Técnica: precio y disponibilidad" onClose={close}>
        {s4.view}
        <div className="form-grid">
          <label>Técnica<select value={tId} onChange={(e) => setTId(e.target.value)}><option value="">Elige…</option>{techs.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
          <label>Precio<input type="number" min={0} step={10000} value={tPrice} onChange={(e) => setTPrice(e.target.value)} /></label>
        </div>
        <div className="toolbar">
          <button disabled={!tId || !tPrice} onClick={() => void updTech({ p_price: Number(tPrice) })}>Fijar precio</button>
          <button disabled={!tId} onClick={() => void updTech({ p_learnable: true })}>Hacer aprendible</button>
          <button disabled={!tId} onClick={() => void updTech({ p_learnable: false })}>No aprendible</button>
          <button disabled={!tId} onClick={() => void updTech({ p_active: false })}>Desactivar</button>
        </div>
      </Popup>}
    </>
  )
}
