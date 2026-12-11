# Fase 4, revisión: pujas, técnicas aparte y alineación libre

## Qué cambia
- **Pestaña Técnicas** dentro de la liga: el mercado de técnicas ya no comparte pantalla con el de jugadores.
- **Pujas.** Cada jugador del mercado se puede **fichar ya** (precio completo) o **abrir una puja** de 15 minutos. Pueden pujar todos los participantes y gana quien más ofrezca al terminar el tiempo.
  - La puja mínima para abrir es el 50 % del precio, y cada puja siguiente debe superar la anterior en al menos 10.000. Una puja nunca iguala el precio: para eso está «Fichar ya».
  - El dinero de tu puja queda **retenido** y se te devuelve si te superan, así el saldo nunca queda negativo. Lo ves en Economía.
  - Si alguien paga el precio completo durante una puja, la puja se cierra y se devuelve el dinero retenido.
  - Las pujas en curso no desaparecen cuando el mercado se renueva.
  - Si el ganador tiene la plantilla llena, se le devuelve el dinero y la carta vuelve al fondo libre.
  - Duración, porcentaje mínimo y subida mínima se pueden cambiar en los ajustes del administrador (y en la Fase 5, al crear la liga).
- **Alineación libre con arrastrar y soltar.** Arrastra jugadores entre el banquillo y el campo, o de un hueco a otro (intercambian). Funciona con ratón y con el dedo; un toque sin arrastrar abre la ficha del jugador. Puedes poner a cualquiera en cualquier posición.
  - Fuera de su posición, la ficha se marca en rojo («en POR») y **restará 10 puntos por partido** (ajustable). Los puntos se restan cuando haya partidos (Fase 7).
  - La plantilla inicial sigue garantizando jugadores de cada posición, y los equipos oficiales de los partidos simulados usarán a cada uno en su posición.
  - Al cambiar de formación, cada titular se recoloca en un hueco de su posición si lo hay.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0006_pujas_y_alineacion_libre.sql` y pulsa **Run**.
2. Sube los archivos nuevos a GitHub y espera a que **Publicar web** salga en verde.
3. Prueba: Mercado → «Abrir puja» en un jugador → con otra cuenta, «Pujar» → espera a que termine (o pídele al administrador que reduzca los minutos de puja) y mira quién se lleva la carta.

## Cierre de pujas sin nadie conectado
Una puja se cierra cuando alguien abre el mercado o pulsa algo, y también en el flujo programado de GitHub Actions, que se ejecuta cada 15 minutos. Por eso, sin nadie conectado, el cierre puede tardar hasta unos 15 minutos de más. Si quieres exactitud al minuto, se puede programar `select public.league_tick_all();` con `pg_cron` en Supabase.

## Límites
- Quien lidera una puja no puede subirla; tiene que esperar a que lo superen.
- No hay prórroga automática al final de una puja.
