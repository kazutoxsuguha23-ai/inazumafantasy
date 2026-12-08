-- Para un amigo que ha olvidado su contraseña (hasta que llegue el panel de la Fase 9).
-- Cambia SU_USUARIO y CONTRASENA_TEMPORAL, ejecuta y borra la consulta del editor.
update auth.users
   set encrypted_password = extensions.crypt('CONTRASENA_TEMPORAL', extensions.gen_salt('bf'))
 where email = 'SU_USUARIO@jugadores.inazuma.invalid'
returning email;
