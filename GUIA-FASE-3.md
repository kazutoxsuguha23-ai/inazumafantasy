# Fase 3: equipos, plantillas y alineaciones

Unos 5 minutos. No hace falta tocar GitHub Secrets ni importar nada.

## Qué hay de nuevo
- Equipo oficial **Restos**: reúne las cartas que no pertenecen a ningún equipo que pueda jugar (sin equipo real o de equipos incompletos). Así todas las cartas jugables pueden puntuar.
- Pantalla **Mi equipo**: crear tu equipo en una liga, recibir plantilla al azar, elegir formación y once, ver el banquillo, la valoración y las técnicas de cada carta.
- Formaciones: 4-4-2, 4-3-3, 3-5-2, 4-5-1, 3-4-3, 5-3-2, 5-4-1 y 4-2-4.
- Ligas mínimas: por ahora el administrador crea una liga con los ajustes por defecto. El menú completo llega en la Fase 5.

## Reglas que ya funcionan
- Plantilla inicial: 18 cartas al azar, con un mínimo de 2 porteros, 4 defensas, 4 medios y 3 delanteros (para poder formar un once). El resto es libre.
- Cada carta nace con 1 a 4 técnicas al azar, solo de las que puede aprender.
- Cada carta es única dentro de una liga: dos equipos no pueden tener la misma.
- Presupuesto inicial: 20 M (se podrá cambiar al crear la liga).
- Cada jugador del once debe estar en su posición. Si cambias la formación, quien ya no encaje pasa al banquillo.
- Técnicas: enseñar una gasta una copia del almacén, solo si la carta puede aprenderla y aún no la tiene. Si el hueco está ocupado, la anterior se pierde. Por ahora el almacén solo se llena con regalos del administrador; el mercado llega en la Fase 4.
- Valoración de una carta (provisional): estadísticas totales × multiplicador de rareza × factor de nivel (70 % en nivel 1, 100 % en nivel 99).

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0003_equipos_y_plantillas.sql` y pulsa **Run**. Debe decir Success.
2. **Actions → Importar catálogo → Run workflow** otra vez, para que se cree Restos. Al final debe verse `teams_ready` 181 y `in_ready_teams` 5283.
3. Sube los archivos nuevos a GitHub y espera a que **Publicar web** salga en verde.
4. Entra como administrador → **Mi equipo** → crea una liga → crea tu equipo.
5. Con una segunda cuenta activa, crea otro equipo en la misma liga y comprueba que no comparte cartas.

## Cómo comprobar que funciona
- [ ] Equipos muestra «Restos» como «Juega partidos».
- [ ] Mi equipo te da 18 cartas, 11 en el campo y el resto en el banquillo.
- [ ] Cambiar la formación recoloca el campo; «Mejor once automático» lo rellena.
- [ ] Elegir una carta del banquillo y pulsar un hueco resaltado la coloca.
- [ ] En una carta ves sus 4 huecos de técnica y puedes olvidar una.
- [ ] Una cuenta no ve los equipos de otra.

## Problemas posibles
| Qué ves | Causa probable | Solución |
| --- | --- | --- |
| «relation already exists» | Ejecutaste la migración dos veces | No pasa nada, ya estaba hecha |
| Restos no aparece | Falta reimportar | Paso 2 |
| «No quedan cartas suficientes» | Catálogo sin importar | Importa el catálogo |
| «No hay ligas abiertas» | Aún no hay ninguna | Créala como administrador |

## Limitaciones
- Aún no se pueden comprar técnicas ni fichar (Fase 4), ni invitar a otros a una liga (Fase 5).
- El nivel y la experiencia existen, pero no suben hasta que haya partidos (Fase 7).
- No se exige un nivel mínimo para enseñar una técnica.
