// El usuario solo ve su nombre. Supabase necesita un "correo", así que se fabrica uno interno.
// El dominio .invalid está reservado: nunca se puede enviar nada a esas direcciones.
export const AUTH_DOMAIN = 'jugadores.inazuma.invalid'
export const MIN_PASSWORD = 8

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase()
}

export function usernameError(raw: string): string | null {
  return /^[a-z0-9_]{3,20}$/.test(normalizeUsername(raw))
    ? null
    : 'Usa de 3 a 20 caracteres: letras sin tildes ni ñ, números o guion bajo.'
}

export function passwordError(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `La contraseña necesita al menos ${MIN_PASSWORD} caracteres.`
  if (new TextEncoder().encode(password).length > 72) return 'La contraseña es demasiado larga.'
  return null
}

export function toAuthEmail(raw: string): string {
  return `${normalizeUsername(raw)}@${AUTH_DOMAIN}`
}
