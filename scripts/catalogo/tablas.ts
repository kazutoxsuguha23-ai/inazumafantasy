// Tablas del catálogo en el orden en que hay que cargarlas (cada una depende de las anteriores).
export const TABLAS = [
  { nombre: 'characters', archivo: 'characters.json', clave: ['id'] },
  { nombre: 'cards', archivo: 'cards.json', clave: ['id'] },
  { nombre: 'card_statistics', archivo: 'card_statistics.json', clave: ['card_id'] },
  { nombre: 'techniques', archivo: 'techniques.json', clave: ['id'] },
  { nombre: 'card_learnsets', archivo: 'card_learnsets.json', clave: ['card_id', 'technique_id'] },
  { nombre: 'official_teams', archivo: 'official_teams.json', clave: ['id'] },
  { nombre: 'official_team_cards', archivo: 'official_team_cards.json', clave: ['team_id', 'card_id'] },
] as const
