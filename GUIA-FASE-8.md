# Fase 8: Visor 2D pixel art (y técnicas en los partidos)

## Técnicas en los partidos (migración 0011)
Si un jugador de tu equipo tiene técnicas equipadas, las usa en los partidos de la liga:
- **Tiro**: más probabilidad de gol (el evento y la narración dicen «con <técnica>»).
- **Regate** y **bloqueo**: más probabilidad de superar o frenar al rival.
- **Parada** (porteros): más probabilidad de detener el disparo y de reducir el gol.
Cuanto mayor la potencia de la técnica, mayor el efecto (con un máximo para que nunca sea automático). Los jugadores sin dueño en la liga no tienen técnicas. Se guarda qué técnicas tenía cada jugador en cada partido.

## Visor 2D
En Partidos → jornada → «Ver partido» se abre el **Visor 2D** (y una segunda pestaña con eventos y estadísticas):
- Campo visto desde arriba, **jugadores pixel art con equipaciones distintas** (el portero de amarillo), balón animado, marcador, minuto y narración.
- **Reproduce exactamente los eventos guardados** en el servidor: saques de centro, pases, regates, recuperaciones, faltas, tarjetas, disparos, paradas, goles, descanso y final. El marcador final del visor coincide siempre con el resultado real.
- Efectos para goles (texto parpadeante, confeti y salto del goleador), tarjetas y faltas.
- **Duración**: un partido dura alrededor de 1 minuto y 15 segundos a ×1, aunque los minutos de juego son 90; hay **×1, ×2, ×4 y ×8**, pausa, empezar de nuevo y **Omitir**. Los eventos importantes se pueden pulsar para saltar a ese momento.
- El partido ya está simulado cuando lo abres: puedes cerrar el navegador y la simulación sigue su calendario.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0011_tecnicas_en_partidos.sql` y pulsa **Run**.
2. Sube los archivos del zip a GitHub y espera el verde de **Publicar web**.
3. Juega una jornada y abre un partido; prueba velocidades y Omitir.
