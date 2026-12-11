# Fase 4, ampliación: pestaña Pujas y notificaciones

## Qué hay de nuevo
- **Pestaña Pujas** en cada liga. Al pulsar «Abrir puja», el jugador sale del Mercado y pasa a Pujas, donde están todas las pujas abiertas de esa liga, ordenadas por lo que les queda. Allí pueden pujar todos los participantes.
- **Insignia roja** a la izquierda de la palabra «Pujas», como una notificación: indica cuántas pujas abiertas hay en las que **no vas ganando**. Quien abre la puja no la ve (va ganando él); los demás ven un 1.
- **Campana de notificaciones** arriba a la derecha, a la izquierda de tu nombre. Reúne los avisos de **todas tus ligas** en una sola bandeja. Si pulsas un aviso, te lleva a su pantalla y se marca como leído. También puedes marcar todos como leídos.
- **Qué avisos llegan ahora**: «Liga X: puja abierta» (a los demás participantes), «te han superado en la puja», «has ganado una puja», «puja devuelta (plantilla llena)» y «puja cerrada» (cuando alguien ficha al precio completo una carta en la que ibas ganando). Los intercambios usarán la misma campana en la Fase 6.
- Los avisos aparecen sin recargar (Realtime); si no hubiera conexión en directo, se comprueban cada 30 segundos y al volver a la pestaña.
- Se guardan los últimos 200 avisos de cada usuario. Si se borra un usuario, se borran sus avisos.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0007_notificaciones.sql` y pulsa **Run**.
2. Sube los archivos nuevos a GitHub y espera a que **Publicar web** salga en verde.
3. Prueba con dos cuentas en la misma liga: una abre una puja en el Mercado; en la otra debe verse el 1 en «Pujas» y en la campana.

## Realtime
Si la campana no se actualiza sola, en Supabase ve a **Database → Publications → supabase_realtime** y comprueba que `notifications` está activada (la migración lo intenta hacer sola).

## Sobre el diseño
La interfaz actual es funcional y sencilla. La Fase 10 está dedicada al diseño final, las animaciones y la accesibilidad, y ahí se pulirá todo (campana, tarjetas, campo y pantallas).
