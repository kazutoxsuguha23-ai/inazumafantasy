# Retoques: popups de administración, calendario y ficha del mercado

**Hay una migración nueva:** ejecuta `0014_calendario_y_ficha_mercado.sql` en el SQL Editor de Supabase.

1. **Administración → Catálogo:** ahora son 5 botones (crear carta o versión, crear equipo, añadir/quitar de un equipo, técnicas de una carta, precio de técnicas). Cada uno abre una ventana con zoom.
2. **Liga → Partidos:** a la derecha hay un calendario mensual. Cada jornada tiene su color (leyenda debajo); las barras de color marcan los días que dura; los días con partido muestran la hora de cada uno (✓ si ya se jugó; pasa el ratón para ver los equipos y el resultado). En móvil baja debajo de la lista.
3. **Mercado y Pujas:** pulsa la imagen de un personaje para ver su media, sus estadísticas y las técnicas. Si la carta ya fue de alguien en esa liga, ves el nivel y las técnicas que conserva; si no, se explica que al fichar recibe de 1 a 4 al azar de las que puede aprender (y se lista cuáles).
