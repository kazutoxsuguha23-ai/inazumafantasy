# Fase 7: Motor de simulación, jornadas y puntuación Fantasy

## Cómo funciona
- **Pestaña Partidos** en cada liga. El creador pulsa **Empezar temporada**: se cierran las inscripciones y se crea el calendario (jornadas y horas entre jornadas, configurables en el menú de la liga).
- **Cada jornada** juegan los equipos oficiales a los que pertenecen los **titulares** de los jugadores de la liga, emparejados al azar (si sobra uno, se le busca rival). En cada partido, cada equipo saca once jugadores **al azar entre todos sus miembros**, con formación aleatoria, sin repetir personaje.
- **El partido** son 90 minutos de jugadas: pases, regates, recuperaciones, faltas, tarjetas, disparos, paradas y goles. **Todo se guarda como eventos** (minuto, tipo, jugador, narración): la Fase 8 (visor 2D) los reproducirá tal cual.
- **Puntos Fantasy** (configurables al crear/editar la liga): jugar, gol según posición, asistencia, parada, recuperación, pase clave, portería a cero, gol encajado (POR/DEF), amarilla, roja y victoria. **Solo puntúan los titulares que estén en tu alineación en ese momento** y que jueguen ese partido; los suplentes no. **Fuera de posición resta** los puntos configurados (10 por defecto) por partido. Un partido nunca puntúa dos veces.
- **Historial**: por jornada ves los partidos, el marcador, los eventos y estadísticas de cada jugador, y el desglose de cada uno de tus jugadores. Cada carta acumula partidos, goles, asistencias, paradas y puntos.
- **Clasificación** con los puntos reales y los de la última jornada. Al terminar la temporada, todos reciben un aviso con el campeón.
- **Sigue sin abrir el navegador**: las jornadas vencidas se juegan con el flujo programado de GitHub (cada 15 minutos) o cuando alguien abre Partidos o Clasificación. El creador también puede pulsar **Jugar la siguiente jornada ahora**.
- Avisos en la campana: temporada empezada, jornada jugada con tus puntos y fin de temporada.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0010_simulacion.sql` y pulsa **Run**.
2. Sube los archivos del zip a GitHub y espera el verde de **Publicar web**.
3. Prueba: crea una liga con 2 cuentas, empieza la temporada y juega una jornada.

## Notas
- Como las estadísticas de las cartas son muy parecidas, el factor suerte pesa mucho; la rareza, el nivel y las técnicas dan ventaja pequeña. El visor 2D y la afinación del equilibrio se pueden ajustar más adelante.
- Las técnicas todavía no influyen en el resultado del partido; si quieres que lo hagan, lo añadimos en la Fase 10 o antes.
