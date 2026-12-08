# Estado del proyecto (resumen para continuar en otra conversación)

## Fases
- Fase 0 (planificación): aprobada.
- Fase 1 (infraestructura y autenticación): entregada, pendiente de que el usuario la pruebe en su Supabase real.
- Siguiente: Fase 2 (esquema del juego, importador, cartas, técnicas, equipos oficiales). No empezar sin confirmación.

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
