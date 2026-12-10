// Convierte los datos de la API comunitaria en las filas de nuestras tablas.
// Es una función pura: mismos datos de entrada, mismas filas de salida.

type Raw = Record<string, any>

const JUEGOS: Record<string, string> = {
  'Inazuma Eleven': 'IE',
  'Inazuma Eleven 2: Firestorm / Blizzard': 'IE2',
  'Inazuma Eleven 3: Lightning Bolt / Bomb Blast / Team Ogre Attacks!': 'IE3',
  'Inazuma Eleven GO: Light / Shadow': 'GO',
  'Inazuma Eleven GO Chrono Stones: Wildfire / Thunderflash': 'CS',
  'Inazuma Eleven GO Galaxy: Big Bang / Supernova': 'GX',
  'Inazuma Eleven Ares': 'ARES',
  'Inazuma Eleven Orion': 'ORION',
  'Inazuma Eleven: Victory Road': 'VR',
}
const POSICIONES: Record<string, string> = { GK: 'POR', DF: 'DEF', MF: 'MED', FW: 'DEL' }
const TIPOS: Record<string, string> = { Shoot: 'shoot', Dribble: 'dribble', Block: 'block', Catch: 'catch' }
const ROLES_JUGABLES = new Set(['Player', 'Player Manager', 'Player Coordinator'])
// Equipos "comodín" de la base de datos: no son equipos reales y no juegan partidos.
export const EQUIPOS_COMODIN = new Set(['Unaffiliated', 'Sub Character'])
// Potencia que se asume cuando la fuente no la trae (mediana de cada tipo).
const POTENCIA_POR_DEFECTO: Record<string, number> = { shoot: 70, catch: 65, block: 60, dribble: 60 }

export function slug(texto: string): string {
  return texto.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '')
}

// Algunas técnicas cambian de elemento según el juego: se usa el de Victory Road, o el primero que haya.
function elementoTecnica(valor: unknown): string | null {
  const v = valor && typeof valor === 'object' ? ((valor as Raw).VR ?? Object.values(valor as Raw)[0]) : valor
  return typeof v === 'string' && v ? v.toLowerCase() : null
}

const nulo = <T>(v: T | undefined | null): T | null => (v === undefined || v === null || v === '' ? null : v)

export type Catalogo = {
  characters: Raw[]
  cards: Raw[]
  card_statistics: Raw[]
  techniques: Raw[]
  card_learnsets: Raw[]
  official_teams: Raw[]
  official_team_cards: Raw[]
}

/** Técnicas que un personaje aprende de forma normal: sin formas especiales ni versiones despertadas. */
export function tecnicasAprendibles(jugador: Raw): { nombre: string; nivel: number | null; historia: boolean }[] {
  const porNombre = new Map<string, { nivel: number | null; historia: boolean }>()
  for (const t of jugador.Techniques ?? []) {
    if (t.Form !== 'Normal' || t.Awakened || !TIPOS[t.Type]) continue
    // El nivel puede venir como número o como "Story" (se aprende al avanzar la historia).
    const nivel: number | null = typeof t.Level === 'number' ? t.Level : null
    const historia = t.Level === 'Story'
    const previo = porNombre.get(t.Name)
    if (!previo) porNombre.set(t.Name, { nivel, historia })
    else if (nivel !== null && (previo.nivel === null || nivel < previo.nivel)) porNombre.set(t.Name, { nivel, historia: false })
  }
  return [...porNombre].map(([nombre, v]) => ({ nombre, ...v }))
}

export function construirCatalogo(jugadores: Raw[], tecnicas: Raw[], equipos: Raw[]) {
  // --- técnicas (solo las cuatro clases de supertécnica; el resto llegará en otra fase)
  const tecnicaPorNombre = new Map<string, Raw>()
  const idsTecnica = new Map<string, string>()
  for (const t of tecnicas) {
    const tipo = TIPOS[t.Type]
    if (!tipo) continue
    const id = slug(t.Name)
    if (!id) throw new Error(`Técnica sin nombre válido: ${JSON.stringify(t.Name)}`)
    if (idsTecnica.has(id)) throw new Error(`Dos técnicas generan el mismo identificador "${id}": ${idsTecnica.get(id)} y ${t.Name}`)
    idsTecnica.set(id, t.Name)
    const potencia = t.Power ?? POTENCIA_POR_DEFECTO[tipo]
    tecnicaPorNombre.set(t.Name, {
      id,
      name: t.Name,
      wiki_name: nulo(t['Wiki name']),
      type: tipo,
      element: elementoTecnica(t.Element),
      power: potencia,
      power_estimated: t.Power === null || t.Power === undefined,
      cost: t.Cost ?? potencia,
      description: nulo(t.Description),
      image_url: nulo(t.Image),
    })
  }

  // --- personajes y cartas
  const personajes = new Map<string, string>()
  const idPorSlug = new Map<string, string>()
  const cartas: Raw[] = []
  const estadisticas: Raw[] = []
  const aprendizajes: Raw[] = []
  const aprendibles = new Set<string>()
  const vistos = new Set<number>()
  const puntosTecnica = new Map<number, number>()
  const equipoDeCarta = new Map<number, string | null>()

  for (const p of jugadores) {
    if (vistos.has(p.ID)) throw new Error(`ID de carta repetido: ${p.ID}`)
    vistos.add(p.ID)
    const juego = JUEGOS[p.Game]
    if (!juego) throw new Error(`Juego desconocido "${p.Game}" (carta ${p.ID}). Añádelo en JUEGOS y en la migración.`)
    const posicion = POSICIONES[p.Position]
    if (!posicion) throw new Error(`Posición desconocida "${p.Position}" (carta ${p.ID})`)
    const elemento = String(p.Element ?? '').toLowerCase()
    if (!['fire', 'forest', 'mountain', 'wind'].includes(elemento)) throw new Error(`Elemento desconocido "${p.Element}" (carta ${p.ID})`)

    const personaje = slug(p.Name)
    if (!personaje) throw new Error(`Carta ${p.ID} sin nombre válido`)
    const previo = idPorSlug.get(personaje)
    if (previo !== undefined && previo !== p.Name) throw new Error(`Los nombres "${previo}" y "${p.Name}" generan el mismo personaje "${personaje}"`)
    idPorSlug.set(personaje, p.Name)
    personajes.set(personaje, p.Name)

    const jugable = ROLES_JUGABLES.has(p.Role) && typeof p.Total === 'number'
    // Una carta por cada equipo real del registro (Axel de Raimon, Axel de Inazuma Japón...).
    // La primera conserva el ID original; las demás reciben un ID derivado y estable.
    if (p.ID >= 100000) throw new Error(`ID de carta demasiado grande: ${p.ID}`)
    const reales = jugable
      ? [...new Set([p.Team, ...(p.Teams ?? [])].filter((t): t is string => !!t && !EQUIPOS_COMODIN.has(t)))]
      : []
    const versiones = reales.length > 1
      ? reales.map((t, k) => ({ id: k === 0 ? p.ID : 1_000_000 + p.ID * 10 + k, equipo: t as string | null }))
      : [{ id: p.ID, equipo: (reales[0] ?? null) as string | null }]
    let puntos = 0
    const lista = jugable ? tecnicasAprendibles(p) : []
    for (const { nombre } of lista) {
      const t = tecnicaPorNombre.get(nombre)
      if (!t) throw new Error(`La carta ${p.ID} aprende "${nombre}", que no está en la lista de técnicas`)
      aprendibles.add(t.id)
      puntos += t.power
    }
    for (const v of versiones) {
      for (const { nombre, nivel, historia } of lista) {
        aprendizajes.push({ card_id: v.id, technique_id: tecnicaPorNombre.get(nombre)!.id, learn_level: nivel, learn_story: historia })
      }
      puntosTecnica.set(v.id, puntos)
      equipoDeCarta.set(v.id, v.equipo)
    }

    for (const v of versiones) {
    cartas.push({
      id: v.id,
      character_id: personaje,
      game_code: juego,
      name: p.Name,
      nickname: nulo(p.Nickname),
      description: nulo(p.Description),
      image_url: nulo(p.Image),
      position: posicion,
      element: elemento,
      gender: nulo(p.Gender),
      role: nulo(p.Role),
      age_group: nulo(p['Age group']),
      school_year: nulo(p['School year']),
      team_main: v.equipo ?? nulo(p.Team),
      archetype: nulo(p.Archetype),
      is_playable: jugable,
      score: 0,
    })

    if (typeof p.Total === 'number') {
      const l = p.Legendary ?? {}
      estadisticas.push({
        card_id: v.id,
        power: p.Power, control: p.Control, technique: p.Technique, pressure: p.Pressure,
        physical: p.Physical, agility: p.Agility, intelligence: p.Intelligence, total: p.Total,
        leg_power: l.Power ?? null, leg_control: l.Control ?? null, leg_technique: l.Technique ?? null,
        leg_pressure: l.Pressure ?? null, leg_physical: l.Physical ?? null, leg_agility: l.Agility ?? null,
        leg_intelligence: l.Intelligence ?? null, leg_total: l.Total ?? null,
      })
    }
    }
  }

  // --- puntuación para repartir rarezas: 40 % estadísticas legendarias, 60 % potencia de sus técnicas
  const estPorCarta = new Map(estadisticas.map((e) => [e.card_id as number, e]))
  const legendarias = cartas.filter((c) => c.is_playable).map((c) => legendariaDe(estPorCarta.get(c.id)!))
  const minLeg = Math.min(...legendarias), maxLeg = Math.max(...legendarias)
  const maxTec = Math.max(...[...puntosTecnica.values()], 1)
  for (const c of cartas) {
    if (!c.is_playable) continue
    const normLeg = maxLeg > minLeg ? (legendariaDe(estPorCarta.get(c.id)!) - minLeg) / (maxLeg - minLeg) : 0
    c.score = Math.round((40 * normLeg + 60 * (puntosTecnica.get(c.id)! / maxTec)) * 1000) / 1000
  }

  // --- equipos oficiales (los comodín no cuentan)
  const imagenEquipo = new Map<string, string | null>(equipos.map((e) => [e.Team, nulo(e.Image)]))
  const miembros = new Map<string, Set<number>>()
  for (const carta of cartas) {
    const nombre = equipoDeCarta.get(carta.id as number)
    if (!carta.is_playable || !nombre) continue
    if (!miembros.has(nombre)) miembros.set(nombre, new Set())
    miembros.get(nombre)!.add(carta.id as number)
  }
  const idsEquipo = new Map<string, string>()
  const equiposOficiales: Raw[] = []
  const equipoCartas: Raw[] = []
  for (const [nombre, ids] of [...miembros].sort((a, b) => a[0].localeCompare(b[0]))) {
    const id = slug(nombre)
    if (idsEquipo.has(id)) throw new Error(`Los equipos "${idsEquipo.get(id)}" y "${nombre}" generan el mismo identificador "${id}"`)
    idsEquipo.set(id, nombre)
    equiposOficiales.push({ id, name: nombre, image_url: imagenEquipo.get(nombre) ?? null })
    for (const cardId of [...ids].sort((a, b) => a - b)) equipoCartas.push({ team_id: id, card_id: cardId })
  }

  const tecnicasFilas = [...tecnicaPorNombre.values()]
    .map((t) => ({ ...t, is_learnable: aprendibles.has(t.id) }))
    .sort((a, b) => a.id.localeCompare(b.id))

  const catalogo: Catalogo = {
    characters: [...personajes].sort((a, b) => a[0].localeCompare(b[0])).map(([id, name]) => ({ id, name })),
    cards: cartas.sort((a, b) => a.id - b.id),
    card_statistics: estadisticas.sort((a, b) => a.card_id - b.card_id),
    techniques: tecnicasFilas,
    card_learnsets: aprendizajes.sort((a, b) => a.card_id - b.card_id || a.technique_id.localeCompare(b.technique_id)),
    official_teams: equiposOficiales,
    official_team_cards: equipoCartas,
  }
  return catalogo
}

function legendariaDe(est: Raw): number {
  // Tres cartas no traen estadísticas legendarias: se estiman con la proporción media de las demás.
  return est.leg_total ?? Math.round(est.total * 1.4)
}
