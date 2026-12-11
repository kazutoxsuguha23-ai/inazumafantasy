# Fase 5: Ligas multijugador

## Qué hay de nuevo
- **Crear tu propia liga** (cualquier usuario activo, hasta 5): nombre, nombre de tu equipo y un menú con todas las reglas: máximo de jugadores, jornadas de la temporada, presupuesto, cartas iniciales y mínimos por posición, mercado (tamaño, horas entre renovaciones, % del precio, % al vender), pujas (minutos, % mínimo, subida mínima), ingresos diarios, límite de caja y puntos menos fuera de posición. Al crearla recibes tu plantilla inicial aleatoria.
- **Código de invitación** de 6 letras. Las ligas creadas por usuarios son privadas: solo entra quien tenga el código («Unirme con un código» en la pantalla Ligas).
- **Gestión del creador** (en el Resumen de la liga): copiar/cambiar el código (el anterior deja de servir), cerrar o reabrir inscripciones, editar los ajustes, expulsar a un jugador y borrar la liga. El administrador puede hacer lo mismo en cualquier liga.
- **Salir de la liga**: tus cartas vuelven al fondo libre de esa liga.
- **Lista de participantes** con equipos y valor; aviso en la campana cuando alguien se une o te expulsan.
- **Pestaña Clasificación**: ya existe y lista los equipos. Los puntos se llenarán con los partidos (Fase 7); mientras, los empates se ordenan por valor del equipo.
- Reparto inicial aleatorio y mercados independientes por liga: ya estaban y siguen igual. Al borrar una liga o un usuario se borra todo lo relacionado.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0008_ligas_multijugador.sql` y pulsa **Run**.
2. Sube los archivos del zip a GitHub y espera el verde de **Publicar web**.
3. Prueba con dos cuentas: una crea una liga y copia el código; la otra lo usa en «Unirme con un código».

## Notas
- Las ligas que ya tenías (creadas por el administrador) siguen siendo abiertas para todos; se les genera un código igualmente.
- Cambiar ajustes después no altera los repartos ya hechos; sí el mercado, las pujas y los ingresos desde ese momento.
- El administrador ve todas las ligas.
