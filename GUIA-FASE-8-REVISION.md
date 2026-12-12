# Fase 8, revisión: técnicas, estado de las cartas y partidos repartidos

## 1. Técnicas de los jugadores en los partidos
- **Tus jugadores** (los que tienes en tu equipo) usan **las técnicas que tú les hayas puesto**.
- **Los demás jugadores** de los equipos oficiales también usan técnicas: cada vez que juegan un partido tienen **de 1 a 4 técnicas al azar de las que pueden aprender**, distintas en cada partido.
- Las técnicas aumentan la probabilidad de gol (tiro), de ganar un regate, de frenar al rival (bloqueo) o de parar (porteros).

## 2. Cada carta conserva su estado en la liga
Cada liga tiene su fondo de cartas y cada carta guarda su **nivel, experiencia, técnicas y estadísticas**. Si vendes una carta modificada (le enseñaste técnicas o subió de nivel), **vuelve al fondo libre de la liga tal cual la dejaste**, y quien la fiche después la recibe con esos cambios (sin técnicas aleatorias nuevas). Lo mismo si el dueño sale de la liga, es expulsado o se borra su usuario. Las demás ligas no se ven afectadas. En los partidos, esa carta (aunque nadie la tenga) juega con su nivel y técnicas guardados.

## 3. Partidos repartidos durante la jornada
- Al empezar una jornada se deciden los emparejamientos y **cada partido se programa a una hora distinta dentro de la jornada** (la duración de la jornada es «Horas entre jornadas»).
- Cada partido **se juega a su hora** (los once de cada equipo se sortean en ese momento) y solo se puede ver cuando ha terminado. La jornada se da por jugada cuando terminan todos sus partidos; entonces llegan los avisos con tus puntos.
- En la pantalla Partidos verás «Jornada N en curso: x de y partidos jugados» y la hora de cada partido pendiente.

## 4. Forzar la simulación: solo el administrador
- El creador de la liga solo **empieza la temporada**.
- Únicamente el **administrador** puede **iniciar la jornada ahora**, **jugar un partido concreto ahora** o **jugar todos los partidos pendientes** (botones en Partidos). Quedan registrados en el historial de auditoría.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0012_estado_cartas_y_partidos_repartidos.sql` y pulsa **Run**.
2. Sube los archivos del zip a GitHub y espera el verde de **Publicar web**.
3. Prueba: crea una liga con dos cuentas, empieza la temporada y, como administrador, inicia la jornada y juega los partidos.

## Notas
- El flujo programado de GitHub (cada 15 minutos) y quien abre Partidos/Clasificación van jugando los partidos cuando les llega la hora, así que la precisión es de unos minutos.
- Todavía no hay forma de subir de nivel jugando (solo lo cambia un administrador). Si quieres que los partidos den experiencia a tus titulares, lo añadimos.
