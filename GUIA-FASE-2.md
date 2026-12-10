# Fase 2: personajes, técnicas y equipos

Unos 20 minutos, todo desde el navegador. Necesitas la Fase 1 funcionando.

## Qué hay de nuevo
- Catálogo con **5.283 cartas jugables**, 5.150 personajes, 708 técnicas aprendibles y 196 equipos oficiales.
- Pantallas **Personajes** (filtros, búsqueda, ficha), **Equipos** y **Técnicas**.
- Rarezas, precios y multiplicadores configurables; el administrador puede cambiar rareza, valor o desactivar una carta desde su ficha.
- Importador automático por GitHub Actions: se puede repetir sin riesgo.

## Cómo funciona
- Cada **carta** es una versión de un personaje en un juego (Mark Evans de IE1, de Ares...). Puedes tener varias.
- Las estadísticas de la fuente son casi iguales para todos (656 a 693 en total). Lo que diferencia a las cartas es la **rareza** (multiplicador de ×1,00 a ×1,26) y sus **técnicas**.
- La rareza se reparte según la potencia de sus técnicas y sus estadísticas legendarias: 40 % Común, 25 % Poco común, 18 % Raro, 10 % Épico, 5 % Legendario, 2 % Mítico.
- Un equipo **puede jugar partidos** si tiene al menos 11 personajes y un portero (180 de 196 lo cumplen).
- Las imágenes se cargan desde la web oficial; si alguna falla, se muestra la inicial del personaje.

## Pasos
1. **Supabase → SQL Editor**: pega `supabase/migrations/0002_catalogo.sql` (si ya la ejecutaste antes, ejecuta solo `0002b_corregir_recalculo.sql`) y pulsa **Run**. Debe terminar sin errores.
2. **Supabase → Settings → API Keys → Secret keys**: copia la clave `sb_secret_...` (botón de mostrar).
3. **GitHub → tu repositorio → Settings → Secrets and variables → Actions → Secrets → New repository secret**.
   Nombre `SUPABASE_SECRET_KEY`, valor la clave. Esa clave nunca debe ir en el código.
4. **Sube los archivos nuevos** del zip al repositorio (**Add file → Upload files**, arrastrando el contenido y aceptando reemplazar).
   Comprueba que se sube `.github/workflows/importar-catalogo.yml` y la carpeta `data/catalogo`.
5. Espera a que **Actions → Publicar web** salga en verde.
6. **Actions → Importar catálogo → Run workflow**. Tarda un par de minutos. Al final debe verse una línea con
   `"playable":5283` y `"teams_ready":180`.
7. Abre la web y entra en **Personajes**.

## Cómo comprobar que funciona
- [ ] Personajes muestra 5283 personajes y las imágenes cargan.
- [ ] Filtra por juego, posición, rareza y equipo; busca "mark evans".
- [ ] En una ficha ves estadísticas, técnicas, equipos y otras versiones.
- [ ] Como administrador ves "Administrar carta"; con otra cuenta activa no.
- [ ] Equipos muestra "Juega partidos" o "Incompleto".
- [ ] Técnicas muestra 708.

## Problemas posibles
| Qué ves | Causa probable | Solución |
| --- | --- | --- |
| Importar falla con 401 o 403 | Clave mal copiada o secreto con otro nombre | Revisa el paso 2 y 3 |
| Importar falla con 404 o "relation does not exist" | No se ejecutó el SQL | Paso 1 |
| Importar falla con "Faltan SUPABASE_URL" | Falta la variable de la Fase 1 | Revisa `VITE_SUPABASE_URL` en Variables |
| Personajes sale vacío | Falta importar, o tu cuenta no está activa | Paso 6 |
| Sin imágenes | La web oficial las bloquea o cambió los enlaces | Se ven las iniciales; no afecta al juego |

## Limitaciones
- Importar actualiza datos, pero no borra cartas que desaparezcan de la fuente.
- Lo que cambies a mano en una carta (rareza, valor) no se pisa al reimportar.
- Fuera por ahora: espíritus guerreros, mixi max, tótems, tácticas y formas especiales.
- Datos de la API comunitaria de Zpidero, basada en Inazugle y en Inazuma Eleven Wiki (CC BY-SA).
