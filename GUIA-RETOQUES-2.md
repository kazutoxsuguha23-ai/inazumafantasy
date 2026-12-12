# Retoques: selectores y cambios en directo

**Migración nueva:** ejecuta `0015_cambios_en_directo.sql` en el SQL Editor de Supabase. Después comprueba en Database → Publications → `supabase_realtime` que aparece `league_events`.

- **Crear carta/versión:** la rareza es un desplegable con todas las rarezas (por defecto «Automática según sus estadísticas»). «Es una versión de…» abre una ventana con buscador para elegir la carta.
- **Añadir/quitar de un equipo, Técnicas de una carta y Nivel de una carta (Admin → Ligas):** la carta se elige igual, con ventana y buscador.
- **Cambios en directo:** cuando cambia algo de una liga (dinero, cartas, equipos, ajustes, miembros, borrado de la liga…) se actualiza a todos sus miembros sin refrescar: resumen, mi equipo, mercado, economía, clasificación, lista de ligas y panel de administración. Si borran la liga o te echan, vuelves a la lista de ligas. Si el tiempo real no conecta, se actualiza solo cada 30 s.
