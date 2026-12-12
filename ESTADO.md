# Estado del proyecto (resumen para continuar en otra conversación)

## Fases
- Fase 0 (planificación): aprobada.
- Fase 1 (infraestructura y autenticación): entregada.
- Fase 2 (catálogo): entregada, pendiente de que el usuario ejecute 0002, importe y la pruebe.
- Fase 2 confirmada por el usuario como funcionando.
- Fase 3 (equipos, plantillas, alineaciones): entregada, pendiente de que el usuario ejecute 0003 y la pruebe.
- Fase 3 confirmada por el usuario.
- Fase 4 (economía y mercados): confirmada por el usuario; revisión con pujas, pestaña de técnicas y alineación libre entregada (0006).
- Siguiente: Fase 5 (ligas multijugador). No empezar sin confirmación.

## Reglas acordadas
- Registro con usuario y contraseña; el administrador activa cada cuenta.
- Puntúan partidos entre equipos oficiales; los que juegan se sortean entre TODOS los miembros del equipo
  (todas sus versiones/juegos, sin repetir personaje en un partido). Sin suplentes genéricos.
- Amistosos usuario contra usuario sin recompensa. Finales de temporada usuario contra usuario.
- El creador de la liga personaliza todo antes de crearla (dinero inicial, jornadas, duración, etc.).
- Plantilla inicial totalmente al azar. Cada carta llega con 1 a 4 técnicas al azar de las que puede aprender.
- Cada versión de un personaje es una carta distinta; se pueden tener varias.
- Mercado de técnicas aparte, 1 unidad por oferta; una técnica puede volver a salir y acumularse; se gasta al enseñarla.
- Fuente de datos prevista: https://github.com/Zpidero/InazumaEleven_API (importar a Supabase; imágenes enlazadas).
- Sin confirmar: la experiencia también para el banquillo.

## Base de datos
- Migración 0001: tablas users_profiles, admin_audit_logs; triggers sobre auth.users.
- Funciones: is_active, is_admin, update_my_profile, admin_set_user_status, admin_set_user_role, ping.
- Para fases siguientes: añadir migraciones nuevas (0002...), no editar la 0001 una vez ejecutada.
  Toda política nueva debe exigir is_active(). Conceder permisos con GRANT explícito.

## Archivos
- src/app, src/features/{auth,home,profile,admin}, src/lib, src/styles
- supabase/{migrations,tests,utilidades}, .github/workflows

## Pendiente
- Verificar contra Supabase real (aquí se probó con PostgreSQL en memoria y un servidor simulado).
- Restablecer contraseñas desde la web (Fase 9; de momento supabase/utilidades).
- Eliminar cuentas desde la web (Fase 9; de momento panel de Supabase).

## Fase 2
- Migración 0002: games, rarities, characters, cards, card_statistics, techniques, card_learnsets, official_teams, official_team_cards.
- Funciones: recompute_catalog (solo service_role), catalog_filters, catalog_search_cards, catalog_card_detail, catalog_teams,
  catalog_search_techniques, admin_update_card, admin_update_rarity, admin_recompute_catalog.
- Datos: data/catalogo/*.json (generados por scripts/catalogo/construir.ts desde la API de Zpidero); importador scripts/catalogo/importar.ts
  y flujo .github/workflows/importar-catalogo.yml (secreto SUPABASE_SECRET_KEY).
- Hechos de los datos: 5.460 registros, 5.283 jugables; estadísticas casi planas (656-693); aprenden ~5 técnicas normales (niveles 1/13/20/30/38, 17 "por historia");
  las 708 técnicas aprendibles son de 4 tipos; 180 de 196 equipos juegan (>=11 personajes y portero); 2.698 cartas jugables están en esos equipos y
  2.585 no pertenecen a ningún equipo real (Unaffiliated/Sub Character).
- Rarezas: percentil de score (40 % legendarias, 60 % potencia de técnicas) con pesos 40/25/18/10/5/2; multiplicadores x1,00 a x1,26; lo fijado por admin no se pisa.
- Precio de técnica: 4.000 por punto de potencia (potencia estimada por tipo si falta).

## Decisiones pendientes
- Cartas sin equipo real (2.585): propuesta, fuera del mercado y de plantillas iniciales salvo opción de la liga. Decidir antes de la Fase 4.
- Sorteo del once en partidos: debe incluir un portero; decidir en Fase 7.
- Experiencia del banquillo: sin confirmar.
- La técnica puede exigir nivel de carta (learn_level): decidir en Fase 3.

## Decisiones del usuario tras la Fase 2
- Equipos incompletos y cartas sin equipo: opción A -> equipo del sistema 'Restos' (id 'restos'), que se rehace en cada recompute_catalog.
- Partidos (Fase 7): el once del equipo oficial se sortea POR POSICIÓN según una formación; si falta alguien en una posición,
  se completa con jugadores de otra posición con penalización de puntuación (criterio mío, a confirmar en Fase 7).

## Fase 3
- Migración 0003: reemplaza recompute_catalog (Restos); tablas leagues, formations, squads, squad_cards, squad_lineup,
  squad_card_techniques, squad_technique_stock (RLS activada, sin permisos directos: todo por funciones).
- Funciones: admin_create_league, open_leagues, create_squad, my_squads, squad_detail, rename_squad, set_formation, set_lineup,
  auto_lineup, teach_technique, forget_technique, admin_grant_technique (+ internas _deal_roster, _auto_lineup, _squad_access, slot_position, card_rating).
- Ajustes de liga por defecto (jsonb leagues.settings): initial_budget 20M, roster_size 18, min_per_position POR2/DEF5/MED5/DEL4 (desde 0004).
- Hueco 1..11 de una formación: 1 portero, luego defensas, medios, delanteros.
- Frontend: src/features/squad/{SquadsPage,SquadPage}.tsx, rutas /equipo y /equipo/:id.
- Tests: 51 (supabase/tests/equipos.test.ts nuevo).
- Pendiente: experiencia del banquillo; nivel mínimo para técnicas; la Fase 5 amplía leagues (códigos, ajustes) y la Fase 4 usa squads.budget y squad_technique_stock.

## Fase 3, revisión (tras la prueba del usuario)
- Una carta por (registro, equipo real): la primera conserva el ID original; las demás usan 1.000.000 + ID*10 + k. 5.740 cartas, 5.563 jugables.
  El catálogo se regenera con scripts/catalogo/construir.ts. recompute_catalog limpia vínculos carta-equipo antiguos.
- Migración 0004: recompute_catalog actualizado, league_detail, squad_detail con team_main.
- Ligas: rutas /ligas y /liga/:id (Resumen, Mi equipo); Mercado, Clasificación, Intercambios y Partidos aparecen desactivadas hasta su fase.
- Campo con fichas y ventana de resumen de jugador (src/features/squad/SquadPage.tsx exporta SquadView).
- Independencia: unique(league_id, card_id) en squad_cards; borrar usuario cascada a squads y todo lo suyo; probado (54 tests).
- Pendiente: crear ligas por usuarios con menú de ajustes (Fase 5); alta manual de versiones (Fase 9).

## Fase 4
- Migración 0005: columnas leagues.market_next_at y last_income_date; tablas economy_transactions, market_listings, technique_listings
  (RLS: lectura solo para participantes vía is_league_member; Realtime con replica identity full).
- Ajustes económicos en leagues.settings (valores por defecto en _cfg_defaults): market_enabled, market_size 12, market_cycle_hours 12,
  market_markup_percent 100, market_rarity_weights, tech_market_size 8, sell_percent 70, income_percent 2, income_hour_utc 6, max_cash 0, min_roster 11, max_roster 30.
- Funciones: market_state (renueva/paga de forma perezosa), buy_card, sell_card, buy_technique, economy_history, admin_update_league_settings,
  admin_market_refresh, league_tick_all (service_role) + internas _log_tx (único punto que mueve dinero), _league_tick, _market_refresh, _assign_techniques.
- create_squad ahora registra el presupuesto inicial en el historial.
- Compra atómica: se borra la oferta (reserva); fallo -> ya_fichado. Pagos diarios con ref única 'income:AAAA-MM-DD'.
- Frontend: src/features/market/{MarketPage,EconomyPage}.tsx; venta desde SquadView. Flujo .github/workflows/mercado-e-ingresos.yml (cada 15 min).
- Tests: 67 (supabase/tests/mercado.test.ts nuevo).
- Pendiente: ingresos atrasados no se acumulan; bonificaciones/penalizaciones; Fase 5 añade creación de ligas por usuarios y menú de ajustes.

## Fase 4, revisión
- Migración 0006: pujas (market_listings.auction_ends_at/top_bid/top_squad), place_bid, _settle_auctions, buy_card actualizado,
  _market_refresh respeta pujas en curso, tipos de movimiento bid_hold/bid_release/auction_win, ajustes auction_minutes (15),
  auction_min_percent (50), auction_min_raise (10000), out_of_position_penalty (10).
- Bloqueo por liga (pg_advisory_xact_lock 'market:'+liga) en pujas, fichajes y cierres; el dinero pujado se retiene (escrow).
- Si una puja ya vencida recibe una operación, se devuelve {ended:true} (no se lanza error) para que el cierre se guarde.
- Alineación libre: set_lineup admite cualquier posición; set_formation recoloca con _refit_lineup; squad_detail.squad.out_of_position_penalty.
  La resta de puntos por jugar fuera de posición se aplica en la Fase 7. Partidos simulados de equipos oficiales: cada jugador en su posición.
- Frontend: pestaña Técnicas (TechMarketPage), useMarket.ts, arrastrar y soltar con punteros en SquadPage.tsx.
- Tests: 77.

## Fase 4, ampliación: notificaciones y pestaña Pujas
- Migración 0007: tabla notifications (RLS: cada usuario lee las suyas; Realtime), _notify/_notify_league, my_notifications, mark_notifications_read;
  place_bid, _settle_auctions y buy_card emiten avisos (auction_opened, outbid, auction_won, auction_refund, auction_closed).
- Frontend: campana en la barra superior (src/features/notifications/NotificationsBell.tsx), pestaña Pujas (PujasPage) con insignia
  (pujas abiertas donde no vas ganando), OfferCard compartido, useMarket elevado a LeagueLayout (contexto del marco de liga).
- Mercado muestra solo lo no pujado; las pujas viven en su pestaña.
- Tests: 83. Pendiente: Fase 6 reutiliza la campana para intercambios; Fase 10 pule el diseño.

## Fase 5: ligas multijugador (hecha)
- Migración 0008: invite_code y join_mode en leagues; _apply_settings (validación única), create_league, join_league, league_update_settings,
  league_regenerate_code, league_set_status, league_kick, league_leave, league_delete, league_standings; open_leagues y league_detail ampliadas.
- Frontend: LeaguesPage (mis ligas, unirse, crear), SettingsForm (menú de reglas), Resumen con código y gestión, pestaña Clasificación.
- Tests: 91 (ligas.test.ts nuevo). e2e navegador con 2 usuarios OK.
- Pendiente (Fase 6): intercambios; Fase 7: puntos reales en la clasificación y uso de season_matchdays.

## Fase 6: intercambios (hecha)
- Migración 0009: trades, trade_cards (RLS: solo las partes), propose_trade, respond_trade (atómico, revalida cartas/saldo/plantilla), cancel_trade,
  league_trades, league_roster, _fill_lineup; tipo de apunte 'trade'. Realtime en trades.
- Frontend: TradesPage (propuestas, historial, popup de nueva propuesta), useTrades, insignia en la pestaña; Popup reutilizable; Ligas con botones y popups.
- Tests: 96. e2e navegador (popups, propuesta, campana, insignia, aceptar, móvil) OK.
- Pendiente: Fase 7 (motor de simulación: puntos reales, season_matchdays, penalización fuera de posición).

## Fase 7: simulación (hecha)
- Migración 0010: matchdays, matches, match_players, match_events, fantasy_points (RLS sin políticas; lectura por funciones); _sim_match/_sim_lineup/_pick/_ev,
  _score_matchday, _play_matchday, _sim_tick (también desde league_tick_all), league_start_season, league_play_matchday_now, league_matchdays,
  matchday_detail, match_detail, league_standings con puntos reales; ajustes matchday_hours y scoring (validados).
- Frontend: MatchesPage (temporada, jornadas, detalle, popup de partido), ajustes de puntuación en SettingsForm, clasificación con puntos.
- Tests: 102. e2e navegador OK. Pendiente: Fase 8 visor 2D (reproduce match_events), Fase 9 admin, Fase 10 diseño.

## Fase 8: visor 2D y técnicas en partidos (hecha)
- Migración 0011: match_players.techs (instantánea de técnicas del dueño), match_events.technique, _tech(); _sim_match usa técnicas (tiro, regate, bloqueo, parada).
- Frontend: MatchViewer (canvas pixel art; reproduce match_events; velocidades x1-x8, pausa, empezar, omitir, saltar a evento), popup con pestañas.
- Tests: 103. e2e navegador: el marcador del visor coincide con el guardado.
- Pendiente: Fase 9 panel de administración; Fase 10 diseño final.

## Revisión de la Fase 8 (migración 0012)
- league_card_state: la carta conserva nivel/xp/técnicas/estadísticas al salir de un equipo (trigger antes de borrar) y las recupera al ser adquirida (trigger tras insertar; guard que evita técnicas aleatorias nuevas).
- Rivales sin dueño: técnicas aleatorias (1-4 de su repertorio) en cada partido; con estado guardado usan el guardado; el rating usa su nivel.
- Partidos repartidos: matches.status/scheduled_at; _open_matchday, _play_match, _score_match, _finish_if_done, _sim_tick.
- Solo admin: admin_start_matchday, admin_play_match, admin_finish_matchday (con auditoría). league_play_matchday_now eliminada.
- Tests: 106. e2e OK. Pendiente: Fase 9 (admin), Fase 10 (diseño); posible XP por partido.

## Fase 9 (panel admin + partidos en directo)
Migración 0013, pantallas /admin/*, Realtime en Partidos, xp_per_match. Pendiente: Fase 10 (diseño final).

## Fase 10 (pulido)
Rutas con carga diferida, animaciones, accesibilidad (skip link, reduced motion). Sin migración. Entrega solo con archivos modificados. Pendiente: Fase 11 (cierre).

## Fase 11 (cierre)
Revisión de seguridad y lista final: GUIA-FASE-11-LISTA-FINAL.md. Proyecto completo.

## Retoques calendario/popups/ficha (migración 0014)

## Retoques 2 (migración 0015): selectores de carta y cambios en directo por liga (league_events)
