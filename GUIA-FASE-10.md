# Fase 10 — Pulido, accesibilidad y rendimiento

Sin cambios en la base de datos: **no hay migración nueva**.

## Qué cambia
- Carga por partes: administración y Partidos solo se descargan al entrar (la web inicial pesa menos).
- Animación suave al cambiar de pantalla, y los botones reaccionan al pasar el ratón y al pulsar.
- Accesibilidad: enlace «Saltar al contenido» (con Tab), foco visible, y se respetan los ajustes del sistema de «reducir movimiento».
- Arreglo: las casillas del resumen de administración tenían un estilo compartido con otra pantalla.

## Cómo subirlo
Descomprime el zip y copia las carpetas encima de tu repositorio (mantienen su ruta). Solo contiene los archivos tocados.

## Verificado / no verificado
Verificado: compila, build, 113 pruebas de base de datos y recorrido completo en navegador (ligas, jornada, visor, clasificación, móvil) sin errores. No verificado en tu Supabase real.
