import { test } from 'node:test'
import assert from 'node:assert/strict'
import { construirCatalogo, slug, tecnicasAprendibles } from './transformar.ts'

const tec = (Name: string, Type: string, Power: number | null, extra = {}) => ({ Name, Type, Element: 'Fire', Power, Cost: Power, ...extra })
const jugador = (ID: number, Name: string, extra = {}) => ({
  ID, Name, Game: 'Inazuma Eleven', Position: 'FW', Element: 'Fire', Role: 'Player', Team: 'Raimon', Teams: ['Raimon'],
  Total: 689, Power: 90, Control: 90, Technique: 90, Pressure: 90, Physical: 90, Agility: 90, Intelligence: 90,
  Legendary: { Total: 950 }, Techniques: [], ...extra,
})
const aprende = (Name: string, Type: string, Level: number | null, Form = 'Normal', Awakened = false) => ({ Name, Type, Level, Form, Awakened })

test('slug quita tildes y signos, y conserva letras de otros alfabetos', () => {
  assert.equal(slug('  Óscar: El Rápido! '), 'oscar-el-rapido')
  assert.notEqual(slug('Last Resort'), slug('Last Resort Σ'))
})

test('solo cuentan las técnicas normales, sin despertar, de las cuatro clases, una vez cada una', () => {
  const p = jugador(1, 'A', {
    Techniques: [
      aprende('Fire Tornado', 'Shoot', 20), aprende('Fire Tornado', 'Shoot', 13), aprende('Hero Move', 'Shoot', 1, 'Hero'),
      aprende('Awake', 'Shoot', 30, 'Normal', true), aprende('Boost', 'Awakening Power', 43), aprende('Keshin X', 'Keshin', 5),
    ],
  })
  assert.deepEqual(tecnicasAprendibles(p), [{ nombre: 'Fire Tornado', nivel: 13, historia: false }])
})

test('se crean cartas, estadísticas, técnicas, aprendizajes y equipos coherentes', () => {
  const c = construirCatalogo(
    [
      jugador(1, 'Axel Blaze', { Techniques: [aprende('Fire Tornado', 'Shoot', 1)] }),
      jugador(2, 'Axel Blaze', { Game: 'Inazuma Eleven GO: Light / Shadow', Teams: ['Raimon', 'Unaffiliated'] }),
      jugador(3, 'Entrenador', { Role: 'Coach', Teams: ['Raimon'] }),
      jugador(4, 'Sin datos', { Total: undefined, Legendary: undefined, Teams: ['Sub Character'] }),
    ],
    [tec('Fire Tornado', 'Shoot', null), tec('Fireball', 'Keshin', 80)],
    [{ Team: 'Raimon', Image: 'https://x/r.png' }],
  )
  assert.equal(c.cards.length, 4)
  assert.equal(c.characters.length, 3)
  assert.deepEqual(c.cards.map((x) => x.is_playable), [true, true, false, false])
  assert.equal(c.card_statistics.length, 3)
  assert.equal(c.techniques.length, 1, 'solo técnicas de las cuatro clases')
  assert.equal(c.techniques[0].power, 70)
  assert.equal(c.techniques[0].power_estimated, true)
  assert.equal(c.techniques[0].is_learnable, true)
  assert.deepEqual(c.card_learnsets, [{ card_id: 1, technique_id: 'fire-tornado', learn_level: 1, learn_story: false }])
  assert.deepEqual(c.official_teams, [{ id: 'raimon', name: 'Raimon', image_url: 'https://x/r.png' }])
  assert.deepEqual(c.official_team_cards, [{ team_id: 'raimon', card_id: 1 }, { team_id: 'raimon', card_id: 2 }])
  assert.ok(c.cards[0].score > c.cards[1].score, 'la carta con técnica puntúa más')
})

test('una técnica que se aprende por historia no tiene nivel', () => {
  const p = jugador(1, 'A', { Techniques: [aprende('Air Ride', 'Dribble', 'Story' as any)] })
  assert.deepEqual(tecnicasAprendibles(p), [{ nombre: 'Air Ride', nivel: null, historia: true }])
})

test('el elemento de una técnica que cambia según el juego usa el de Victory Road', () => {
  const c = construirCatalogo([], [{ ...tec('Gungnir', 'Shoot', 70), Element: { IE2: 'Wind', CS: 'Forest', VR: 'Fire' } }], [])
  assert.equal(c.techniques[0].element, 'fire')
})

test('los datos incoherentes se rechazan con un mensaje claro', () => {
  assert.throws(() => construirCatalogo([jugador(1, 'A', { Game: 'Inazuma Eleven 9' })], [], []), /Juego desconocido/)
  assert.throws(() => construirCatalogo([jugador(1, 'A', { Position: 'ST' })], [], []), /Posición desconocida/)
  assert.throws(() => construirCatalogo([jugador(1, 'A'), jugador(1, 'B')], [], []), /repetido/)
  assert.throws(() => construirCatalogo([jugador(1, 'A', { Techniques: [aprende('Nada', 'Shoot', 1)] })], [], []), /no está en la lista/)
  assert.throws(() => construirCatalogo([], [tec('A-B', 'Shoot', 50), tec('A B', 'Shoot', 50)], []), /mismo identificador/)
  assert.throws(() => construirCatalogo([jugador(1, 'A-B'), jugador(2, 'A B')], [], []), /mismo personaje/)
})
