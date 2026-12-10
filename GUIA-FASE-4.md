# Fase 4: economía y mercados

Unos 10 minutos. Primero la base de datos y, después, la web.

## Qué hay de nuevo
- **Mercado de jugadores por liga**, compartido por todos sus participantes: imagen, nombre, posición, rareza y precio. Cuando alguien ficha, la oferta desaparece para todos sin recargar (Supabase Realtime).
- **Mercado de técnicas** aparte: cada oferta es única (el primero que la compra se la lleva), la misma técnica puede volver a salir y las copias se acumulan en tu almacén.
- **Fichar** (el jugador llega con 1 a 4 técnicas al azar de las que puede aprender) y **vender** al sistema (recuperas el 70 % del valor por defecto). Una carta vendida vuelve al fondo libre de la liga.
- **Ingresos diarios**: 2 % del valor de la plantilla por defecto, un único pago por día y liga.
- **Historial económico** (pestaña Economía) y panel de ajustes para el administrador (pestaña Mercado).
- Cada liga tiene su propia economía, su mercado y su fondo de cartas.

## Cómo se evitan los problemas
- Fichar es atómico: la oferta se reserva borrándola; si dos personas pulsan a la vez, solo una puede borrarla, y la otra recibe «Otro jugador se te ha adelantado».
- El saldo no puede ser negativo (lo impide la propia base de datos) y solo cambia desde funciones del servidor, nunca desde el navegador.
- Cada pago diario lleva una referencia única por día: aunque el proceso se ejecute dos veces, no cobra dos veces.
- No se puede vender por debajo de 11 jugadores ni fichar por encima de 30.

## Actualización automática (sin servicios de pago)
- Cada vez que alguien abre el mercado, el servidor comprueba si toca renovar o pagar y lo hace.
- Además, el flujo **Mercado e ingresos** de GitHub Actions se ejecuta cada 15 minutos y lo hace aunque no haya nadie conectado. GitHub puede retrasar esas tareas unos minutos, y por eso la web también lo comprueba.
- Si más adelante quieres precisión de minuto, Supabase incluye `pg_cron` en el plan gratuito y se puede programar `select public.league_tick_all();`.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0005_economia_y_mercado.sql` y pulsa **Run**.
2. Sube los archivos nuevos a GitHub (incluida la carpeta `.github/workflows`) y espera a que **Publicar web** salga en verde.
3. **Actions → Mercado e ingresos → Run workflow** una vez. Debe salir en verde y devolver un número.
4. Abre una liga → pestaña **Mercado**. Debes ver 12 jugadores y 8 técnicas. Si no hay Realtime, verás «Reconectando…» y la página se refresca sola cada 20 segundos.
5. Con una segunda cuenta en la misma liga, abre el mercado de las dos y ficha una carta con una: debe desaparecer de la otra sin recargar.

## Realtime
Si «Sincronización» no pasa a «En directo», en Supabase ve a **Database → Publications → supabase_realtime** y comprueba que `market_listings` y `technique_listings` están activadas. La migración lo intenta hacer sola.

## Cómo comprobar que funciona
- [ ] Mercado: 12 jugadores y 8 técnicas, con cuenta atrás de renovación.
- [ ] Fichar baja tu caja y aparece en Economía; el jugador llega a tu banquillo.
- [ ] Comprar una técnica la añade a tu almacén; puedes enseñarla desde la ficha del jugador.
- [ ] Vender desde la ficha del jugador te ingresa el 70 % del valor.
- [ ] El administrador puede cambiar tamaño, ciclo, porcentajes y renovar el mercado a mano.

## Límites
- Los ingresos se pagan una vez por día, aunque la liga haya estado sin ejecutarse varios días (no se acumulan atrasados).
- Los ajustes de la liga los cambia el administrador desde la pestaña Mercado; el menú completo al crear la liga llega en la Fase 5.
- No hay todavía bonificaciones ni penalizaciones económicas especiales.
- Las técnicas que tenía un jugador se pierden si lo vendes.
