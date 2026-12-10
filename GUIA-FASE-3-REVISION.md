# Fase 3, revisión: versiones, liga en su pestaña y campo nuevo

## Qué cambia
- **Una carta por versión.** Antes un personaje de un juego era una sola carta con varios equipos. Ahora cada equipo es una carta distinta: Axel de Raimon y Axel de Inazuma National (y los de Ares, Victory Road...). Cada versión solo juega con su equipo. La carta original conserva su identificador, así que tus equipos ya creados siguen igual. Pasan de 5.283 a **5.563 cartas jugables**.
- **Liga en su propia zona.** Menú **Ligas**: lista de ligas y, al crear una, se abre su pestaña con Resumen y Mi equipo (Mercado, Clasificación, Intercambios y Partidos aparecerán en sus fases).
- **Campo nuevo.** Forma de campo real, jugadores como fichas con su posición (POR, DEF, MED, DEL) debajo y banquillo aparte. Al pulsar un jugador se abre su resumen: estadísticas, equipo y juego, cambiar por otro de su posición o mandarlo al banquillo, y editar técnicas.
- **Cada liga es independiente.** Cada carta tiene un solo dueño dentro de una liga; otra liga puede tener las mismas. Si una carta se vende o se borra al usuario, vuelve al fondo libre de esa liga.
- **Borrar un usuario** borra su equipo, jugadores, técnicas y almacén sin dar error. Las ligas y la auditoría se conservan.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0004_versiones_y_liga.sql` y pulsa Run.
2. Sube los archivos nuevos a GitHub (incluida la carpeta `data/catalogo`) y espera a que **Publicar web** salga en verde.
3. **Actions → Importar catálogo → Run workflow**. Al final debe verse `playable` 5563.
4. Entra en **Ligas**, abre tu liga y comprueba **Mi equipo**.

## Límites
- La API solo trae un registro por personaje y juego, con una lista de equipos. No hay registros separados de «Raimon 2» o de IE2 e IE3. Esas versiones solo se podrán añadir a mano desde el panel de administrador (Fase 9).
- Las versiones de un mismo registro tienen las mismas estadísticas y técnicas; su rareza puede variar.
- La plantilla inicial garantiza 2 porteros, 5 defensas, 5 medios y 4 delanteros, así que cualquier formación se puede rellenar. Los huecos vacíos solo aparecerán si vendes jugadores.
- Crear ligas sigue siendo cosa del administrador hasta la Fase 5.
