-- FASE 1: cuentas, activación, roles y auditoría.
-- Se ejecuta UNA sola vez en el SQL Editor de Supabase.
begin;

create table public.users_profiles (
  id           uuid primary key references auth.users (id) on delete cascade,
  username     text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text not null check (char_length(display_name) between 2 and 24),
  role         text not null default 'user'    check (role in ('user', 'admin')),
  status       text not null default 'pending' check (status in ('pending', 'active', 'blocked')),
  created_at   timestamptz not null default now(),
  activated_at timestamptz
);
create index users_profiles_status_idx on public.users_profiles (status, created_at);

create table public.admin_audit_logs (
  id          bigint generated always as identity primary key,
  admin_id    uuid references public.users_profiles (id) on delete set null,
  action      text not null,
  target_id   uuid,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index admin_audit_logs_fecha_idx on public.admin_audit_logs (created_at desc);

-- Al crearse una cuenta en Supabase Auth, se crea su perfil en estado pendiente.
-- El nombre de usuario sale SOLO de la dirección interna, nunca de datos que envíe el navegador.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_local  text := lower(split_part(coalesce(new.email, ''), '@', 1));
  v_domain text := lower(split_part(coalesce(new.email, ''), '@', 2));
begin
  if v_domain <> 'jugadores.inazuma.invalid' or v_local !~ '^[a-z0-9_]{3,20}$' then
    raise exception 'registro_no_permitido';
  end if;
  insert into public.users_profiles (id, username, display_name)
  values (new.id, v_local, v_local);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- La dirección interna es el nombre de usuario: no se puede cambiar después.
create function public.block_email_change() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.email is distinct from old.email then
    raise exception 'usuario_no_modificable';
  end if;
  return new;
end $$;

create trigger on_auth_user_email_change
  before update of email on auth.users
  for each row execute function public.block_email_change();

-- Comprobaciones reutilizables por las políticas de esta fase y las siguientes.
create function public.is_active() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users_profiles
                 where id = (select auth.uid()) and status = 'active');
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.users_profiles
                 where id = (select auth.uid()) and status = 'active' and role = 'admin');
$$;

-- Permisos: el navegador solo puede LEER, y solo lo que permita RLS.
alter table public.users_profiles   enable row level security;
alter table public.admin_audit_logs enable row level security;
revoke all on public.users_profiles, public.admin_audit_logs from anon, authenticated;
grant select on public.users_profiles, public.admin_audit_logs to authenticated;

create policy perfil_propio_o_admin on public.users_profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_admin()));

create policy auditoria_solo_admin on public.admin_audit_logs
  for select to authenticated
  using ((select public.is_admin()));

-- Cambiar el nombre visible.
create function public.update_my_profile(p_display_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_display_name, ''));
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if char_length(v_name) not between 2 and 24 then raise exception 'nombre_invalido'; end if;
  update public.users_profiles set display_name = v_name where id = (select auth.uid());
end $$;

-- Activar o bloquear cuentas (solo administradores).
create function public.admin_set_user_status(p_user uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text;
begin
  -- Un cambio administrativo cada vez: evita que dos admins se bloqueen a la vez.
  perform pg_advisory_xact_lock(hashtext('admin_users'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_status is null or p_status not in ('active', 'blocked') then raise exception 'estado_invalido'; end if;
  if p_user = (select auth.uid()) then raise exception 'no_sobre_ti_mismo'; end if;

  select status into v_old from public.users_profiles where id = p_user for update;
  if not found then raise exception 'usuario_no_existe'; end if;
  if v_old = p_status then return; end if;

  update public.users_profiles
     set status = p_status,
         activated_at = case when p_status = 'active' then coalesce(activated_at, now()) else activated_at end
   where id = p_user;

  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'user_status', p_user, jsonb_build_object('antes', v_old, 'despues', p_status));
end $$;

-- Dar o quitar el rol de administrador.
create function public.admin_set_user_role(p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_old text; v_status text;
begin
  perform pg_advisory_xact_lock(hashtext('admin_users'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_role is null or p_role not in ('user', 'admin') then raise exception 'rol_invalido'; end if;
  if p_user = (select auth.uid()) then raise exception 'no_sobre_ti_mismo'; end if;

  select role, status into v_old, v_status from public.users_profiles where id = p_user for update;
  if not found then raise exception 'usuario_no_existe'; end if;
  if p_role = 'admin' and v_status <> 'active' then raise exception 'activa_la_cuenta_primero'; end if;
  if v_old = p_role then return; end if;

  update public.users_profiles set role = p_role where id = p_user;
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'user_role', p_user, jsonb_build_object('antes', v_old, 'despues', p_role));
end $$;

-- Consulta mínima para el aviso periódico de actividad.
create function public.ping() returns text
language sql stable set search_path = '' as $$ select 'ok'::text $$;

revoke execute on function
  public.handle_new_user(), public.block_email_change(), public.is_active(), public.is_admin(),
  public.update_my_profile(text), public.admin_set_user_status(uuid, text),
  public.admin_set_user_role(uuid, text), public.ping()
from public, anon, authenticated;

grant execute on function
  public.is_active(), public.is_admin(), public.update_my_profile(text),
  public.admin_set_user_status(uuid, text), public.admin_set_user_role(uuid, text)
to authenticated;
grant execute on function public.ping() to anon, authenticated;

commit;
