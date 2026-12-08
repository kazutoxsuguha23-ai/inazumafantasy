const MESSAGES: Record<string, string> = {
  invalid_credentials: 'Usuario o contraseña incorrectos.',
  user_already_exists: 'Ese nombre de usuario ya está cogido.',
  email_exists: 'Ese nombre de usuario ya está cogido.',
  weak_password: 'Esa contraseña es demasiado débil. Usa una más larga.',
  same_password: 'La nueva contraseña tiene que ser distinta de la actual.',
  over_request_rate_limit: 'Demasiados intentos. Espera unos minutos.',
  over_email_send_rate_limit: 'Falta desactivar "Confirm email" en Supabase.',
  signup_disabled: 'El registro está cerrado.',
  reauthentication_needed: 'Cierra sesión, vuelve a entrar e inténtalo de nuevo.',
  cuenta_no_activa: 'Tu cuenta no está activa.',
  nombre_invalido: 'El nombre debe tener entre 2 y 24 caracteres.',
  solo_admin: 'Necesitas ser administrador.',
  no_sobre_ti_mismo: 'No puedes cambiar tu propia cuenta.',
  activa_la_cuenta_primero: 'Activa la cuenta antes de hacerla administradora.',
  usuario_no_existe: 'Ese usuario ya no existe.',
}

export function errorMessage(error: unknown): string {
  const e = error as { code?: string; message?: string } | null
  return (
    MESSAGES[e?.code ?? ''] ??
    MESSAGES[e?.message ?? ''] ??
    'No se ha podido completar. Revisa la conexión e inténtalo de nuevo.'
  )
}
