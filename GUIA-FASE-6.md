# Fase 6: Intercambios (y retoque de la pantalla Ligas)

## Retoque en Ligas
La pantalla Ligas muestra tus ligas y solo dos botones: **Unirme a una liga** y **Crear liga**. Cada uno abre una ventana emergente con animación de zoom con rebote (se cierra con la X, pulsando fuera o con Escape): la primera pide código y nombre de equipo; la segunda, el menú completo de reglas.

## Intercambios
- Pestaña **Intercambios** en cada liga, con una **insignia** a la izquierda de la palabra cuando tienes propuestas recibidas pendientes.
- **Nueva propuesta**: eliges al rival, las cartas que das y las que recibes (con buscador), dinero opcional (tú pagas o te pagan) y un mensaje. Puede ser solo cartas, solo dinero o ambos.
- El rival recibe un aviso en la **campana** y ve la propuesta con **Aceptar** o **Rechazar**; quien propone puede **Retirarla**. Cada propuesta caduca a las 72 horas; máximo 10 pendientes por equipo.
- Las cartas viajan con su **nivel y sus técnicas**. Al aceptar se valida otra vez todo en el servidor y de forma atómica: que cada carta siga siendo de quien la ofrece, que haya saldo y que ningún equipo quede por debajo del mínimo ni por encima del máximo de cartas. Si algo falla, no cambia nada.
- Si una carta ya no está donde estaba, la propuesta se anula sola, y también las demás propuestas pendientes que usaban esa carta.
- Las alineaciones se rellenan solas con el banquillo cuando se va un titular. El dinero queda en el historial de Economía (tipo «trade»).
- Aparecen avisos de: propuesta recibida, aceptada, rechazada o retirada/anulada.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0009_intercambios.sql` y pulsa **Run**.
2. Sube los archivos del zip a GitHub y espera el verde de **Publicar web**.
3. Prueba con dos cuentas en la misma liga: una propone, la otra acepta.
4. Si los avisos no llegan solos, en Database → Publications → `supabase_realtime` comprueba que `trades` está activada.
