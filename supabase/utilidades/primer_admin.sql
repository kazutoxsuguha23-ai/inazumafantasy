-- Regístrate primero en la web. Después cambia TU_USUARIO (en minúsculas) y ejecuta.
update public.users_profiles
   set role = 'admin', status = 'active', activated_at = now()
 where username = 'TU_USUARIO'
returning username, role, status;
-- Debe devolver exactamente una fila.
