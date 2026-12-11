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
  nombre_invalido: 'El nombre debe tener entre 2 y 30 caracteres.',
  solo_admin: 'Necesitas ser administrador.',
  no_sobre_ti_mismo: 'No puedes cambiar tu propia cuenta.',
  activa_la_cuenta_primero: 'Activa la cuenta antes de hacerla administradora.',
  carta_no_existe: 'Esa carta no existe.',
  rareza_no_existe: 'Esa rareza no existe.',
  rareza_invalida: 'Los datos de la rareza no son válidos.',
  valor_invalido: 'El valor no es válido.',
  pesos_invalidos: 'Al menos una rareza necesita peso mayor que 0.',
  no_es_tuyo: 'Ese equipo o esa carta no es tuyo.',
  liga_no_disponible: 'Esa liga no está disponible.',
  ya_tienes_equipo: 'Ya tienes un equipo en esa liga.',
  sin_cartas_suficientes: 'No quedan cartas suficientes para repartir.',
  formacion_no_existe: 'Esa formación no existe.',
  alineacion_invalida: 'La alineación no es válida.',
  carta_repetida: 'Un jugador no puede ocupar dos huecos.',
  carta_no_es_tuya: 'Esa carta no es de tu equipo.',
  posicion_incorrecta: 'Ese jugador no juega en esa posición.',
  hueco_invalido: 'Ese hueco de técnica no existe.',
  tecnica_incompatible: 'Esa carta no puede aprender esa técnica.',
  ya_la_tiene: 'Esa carta ya conoce esa técnica.',
  sin_stock: 'No te queda ninguna copia de esa técnica.',
  ajustes_invalidos: 'Los ajustes de la liga no son válidos.',
  no_eres_miembro: 'No participas en esa liga.',
  ya_fichado: 'Otro jugador se te ha adelantado: esa oferta ya no está disponible.',
  saldo_insuficiente: 'No tienes dinero suficiente.',
  plantilla_llena: 'Tu plantilla ya está llena.',
  plantilla_minima: 'No puedes vender: tu plantilla no puede quedarse con menos jugadores.',
  puja_baja: 'Tu puja es demasiado baja: debe llegar al mínimo indicado.',
  usa_fichar: 'Esa cantidad iguala el precio: usa «Fichar ya».',
  puja_invalida: 'Esa puja no es válida.',
  ya_eres_el_mejor: 'Ya eres el mejor postor de esta puja.',
  mercado_cerrado: 'El mercado está cerrado en esta liga.',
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
