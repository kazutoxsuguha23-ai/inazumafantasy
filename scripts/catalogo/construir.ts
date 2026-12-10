// Uso: node --experimental-strip-types scripts/catalogo/construir.ts <carpeta con players.json, techniques.json y teams.json> [carpeta de salida]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { construirCatalogo } from './transformar.ts'

const [entrada, salida = 'data/catalogo'] = process.argv.slice(2)
if (!entrada) {
  console.error('Falta la carpeta con los datos de la API.')
  process.exit(1)
}
const leer = (f: string) => JSON.parse(readFileSync(join(entrada, f), 'utf8'))
const catalogo = construirCatalogo(leer('players.json'), leer('techniques.json'), leer('teams.json'))
mkdirSync(salida, { recursive: true })
for (const [tabla, filas] of Object.entries(catalogo)) writeFileSync(join(salida, `${tabla}.json`), JSON.stringify(filas))
const jugables = catalogo.cards.filter((c) => c.is_playable).length
console.log(
  `Catálogo: ${catalogo.cards.length} cartas (${jugables} jugables), ${catalogo.characters.length} personajes, ` +
    `${catalogo.techniques.length} técnicas, ${catalogo.card_learnsets.length} aprendizajes, ${catalogo.official_teams.length} equipos.`,
)
