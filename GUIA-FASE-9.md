# Fase 9 — Panel de administración + partidos en directo

## Qué hay de nuevo
- **Partidos en directo:** cuando el admin inicia una jornada o fuerza un partido, a todos los de la liga se les actualiza solo (aparece "Ver partido") sin refrescar. Si el tiempo real no conecta, se actualiza cada 30 s.
- **Administración** (solo admin, menú lateral): Resumen, Usuarios, Ligas (ajustar dinero, nivel de carta, reiniciar temporada, borrar liga), Catálogo (crear cartas/versiones, equipos, técnicas aprendibles, precio de técnicas) y Auditoría.
- **Experiencia por partido:** cada carta que juega gana 25 XP (configurable en ajustes de la liga, "Experiencia por partido"); 100 XP = 1 nivel, máximo 99.

## Pasos
1. Supabase → SQL Editor → pega y ejecuta `0013_panel_admin.sql`.
2. Sube los archivos del zip a tu repositorio de GitHub (sustituyendo) y espera al despliegue.
3. Comprueba en Database → Publications → `supabase_realtime` que están `matches` y `matchdays`.
4. Prueba: con dos navegadores en la misma liga, inicia una jornada como admin y mira que al otro le aparece sin refrescar.

## Verificado / no verificado
Verificado: 113 pruebas de base de datos, compilación y build. No verificado contra Supabase real: el tiempo real y las pantallas de admin.
