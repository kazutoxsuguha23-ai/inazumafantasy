# Fase 1: puesta en marcha

Todo se hace desde el navegador. No hay que instalar nada. Calcula unos 30 minutos.

## Qué hemos construido y para qué sirve
La base del juego: registro, inicio de sesión, activación de cuentas, perfil y roles.
Todo lo que venga después se apoya en estos permisos.

## Cómo funciona por dentro
- La web (React) está en GitHub Pages. Los datos y las reglas están en Supabase.
- Escribes un usuario; por dentro se convierte en `usuario@jugadores.inazuma.invalid`.
  Nunca se envía ningún correo.
- Cada cuenta nueva queda **pendiente**. Si intenta entrar, la web lee su estado y cierra la sesión.
- Aunque alguien se salte la web, la base de datos solo le deja ver su propio perfil.
- El navegador no puede escribir en las tablas: los cambios pasan por funciones que comprueban quién eres.

## 1. Crear el proyecto en Supabase
1. Entra en supabase.com, crea una cuenta y pulsa **New project** (plan Free).
2. Pon un nombre, genera la contraseña de la base de datos y **guárdala**. Elige una región europea.
3. Si te pregunta por la **Data API**, déjala activada.

## 2. Crear las tablas
1. Abre **SQL Editor**, pega todo `supabase/migrations/0001_cuentas_y_permisos.sql` y pulsa **Run**.
2. Debe terminar sin errores. Se ejecuta una sola vez.

## 3. Ajustar el inicio de sesión
En **Authentication → Sign In / Providers**:
1. Registro de usuarios nuevos: **activado**.
2. Proveedor **Email**: activado.
3. **Confirm email: DESACTIVADO** (imprescindible).
4. Longitud mínima de contraseña: **8**.
5. Inicios de sesión anónimos: desactivados.

## 4. Copiar dos datos
- **Project URL** (botón **Connect**, o ajustes del proyecto). Tiene la forma `https://xxxx.supabase.co`.
- **Publishable key**, que empieza por `sb_publishable_` (ajustes → **API Keys**).

La publishable key puede ser pública. La **secret key** (`sb_secret_`) no la copies a ningún sitio.

## 5. Subir el código a GitHub
1. En github.com crea un repositorio nuevo, por ejemplo `inazuma-fantasy`.
   Con GitHub gratuito, Pages exige que sea **público**: el código se verá, tus datos no.
2. Descomprime `inazuma-fantasy-fase1.zip`.
3. En el repositorio: **Add file → Upload files**, arrastra **el contenido** de la carpeta
   (no la carpeta en sí) y confirma en la rama `main`.
4. Comprueba que aparece la carpeta `.github`. En Mac está oculta: pulsa `Cmd + Shift + .` para verla.
   Si no se sube, usa **Add file → Create new file**, escribe `.github/workflows/publicar.yml`
   y pega su contenido; repite con `despertar.yml`.

## 6. Configurar y publicar
1. **Settings → Pages → Source: GitHub Actions**.
2. **Settings → Secrets and variables → Actions → pestaña Variables → New repository variable**. Crea:
   - `VITE_SUPABASE_URL` con la Project URL
   - `VITE_SUPABASE_PUBLISHABLE_KEY` con la publishable key
3. **Actions → Publicar web → Run workflow**. Cuando salga en verde, el enlace de tu web aparece
   en el propio resultado y en Settings → Pages.

Es normal ver una ejecución en rojo anterior a este paso: se lanzó al subir los archivos, antes de configurar.

## 7. Hacerte administrador
1. Abre tu web y crea tu cuenta.
2. En el SQL Editor pega `supabase/utilidades/primer_admin.sql`, cambia `TU_USUARIO` y ejecútalo.
3. Vuelve a la web e inicia sesión. Verás la pestaña **Usuarios**.

## Cómo comprobar que funciona
- [ ] En una ventana privada, crea una segunda cuenta.
- [ ] Intenta entrar con ella: debe decir que está pendiente.
- [ ] Con tu cuenta, actívala en Usuarios.
- [ ] La segunda cuenta ya entra y no ve la pestaña Usuarios.
- [ ] Cambia su nombre visible y su contraseña en Perfil.
- [ ] Bloquéala: al volver a su ventana (o en un minuto) se cierra su sesión.
- [ ] Intenta registrar un nombre repetido: debe rechazarlo.
- [ ] Abre la web desde el móvil.
- [ ] En Actions, ejecuta a mano **Mantener Supabase activo**: debe salir en verde.

## Problemas posibles
| Qué ves | Causa probable | Solución |
| --- | --- | --- |
| "Falta la configuración" | Variables mal escritas | Revisa el paso 6 y vuelve a publicar |
| "Falta desactivar Confirm email" | Paso 3 incompleto | Desactívalo y borra esa cuenta en Authentication → Users |
| No se puede crear ninguna cuenta | No se ejecutó el SQL o el registro está desactivado | Repasa los pasos 2 y 3 |
| La publicación falla en `npm ci` | No se subió `package-lock.json` | Súbelo |
| La publicación falla al desplegar | Pages no está en GitHub Actions | Paso 6.1 |
| Pantalla "No se ha podido completar" | URL o clave erróneas, o proyecto pausado | Revisa los datos o reactiva el proyecto en Supabase |

## Limitaciones
- Una contraseña olvidada se cambia con `supabase/utilidades/restablecer_contrasena.sql`.
- Para eliminar una cuenta: Authentication → Users en Supabase. Desde la web puedes bloquearla.
- Cualquiera que conozca la web puede registrarse, pero no entra sin tu activación.
- El aviso de actividad ayuda a evitar la pausa, sin garantizarlo. GitHub desactiva las tareas
  programadas tras 60 días sin cambios en el repositorio; se reactivan desde Actions.
