-- Fase 5: ligas multijugador (crear con menú de ajustes, código de invitación, unirse, expulsar, salir, clasificación).

-- ===== Columnas nuevas =====
alter table public.leagues add column invite_code text;
alter table public.leagues add column join_mode text not null default 'open' check (join_mode in ('open', 'code'));

create function public._new_code() returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  loop
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::integer, 1), '') into v from generate_series(1, 6);
    exit when not exists (select 1 from public.leagues where invite_code = v);
  end loop;
  return v;
end $$;

update public.leagues set invite_code = public._new_code() where invite_code is null;
alter table public.leagues alter column invite_code set default public._new_code();
alter table public.leagues alter column invite_code set not null;
alter table public.leagues add constraint leagues_invite_code_key unique (invite_code);

-- Ajustes por defecto: se añaden máximo de jugadores y duración de la temporada (la usará la Fase 7).
create or replace function public._cfg_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'market_enabled', true, 'market_size', 12, 'market_cycle_hours', 12, 'market_markup_percent', 100,
    'market_rarity_weights', jsonb_build_object('common', 45, 'uncommon', 28, 'rare', 15, 'epic', 8, 'legendary', 3.5, 'mythic', 0.5),
    'tech_market_size', 8, 'sell_percent', 70,
    'income_percent', 2, 'income_hour_utc', 6, 'max_cash', 0,
    'min_roster', 11, 'max_roster', 30,
    'auction_minutes', 15, 'auction_min_percent', 50, 'auction_min_raise', 10000, 'out_of_position_penalty', 10,
    'max_players', 8, 'season_matchdays', 10);
$$;

-- ===== Validación y aplicación de ajustes (la usan creación, el dueño y el administrador) =====
create function public._apply_settings(p_league uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; v_num numeric; v_ok boolean; v_new jsonb;
begin
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'ajustes_invalidos'; end if;
  for k, v in select key, value from jsonb_each(p_settings) loop
    v_num := case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric end;
    if k = 'market_enabled' then v_ok := jsonb_typeof(v) = 'boolean';
    elsif k = 'market_rarity_weights' then
      v_ok := jsonb_typeof(v) = 'object'
        and not exists (select 1 from jsonb_each(v) e where e.key not in (select id from public.rarities)
                        or case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric < 0 else true end)
        and (select coalesce(sum((e.value #>> '{}')::numeric), 0) from jsonb_each(v) e) > 0;
    elsif k = 'min_per_position' then
      v_ok := jsonb_typeof(v) = 'object'
        and not exists (select 1 from jsonb_each(v) e where e.key not in ('POR', 'DEF', 'MED', 'DEL')
                        or case when jsonb_typeof(e.value) = 'number'
                                then not ((e.value #>> '{}')::numeric between 0 and 20 and (e.value #>> '{}')::numeric = trunc((e.value #>> '{}')::numeric))
                                else true end);
    else
      v_ok := v_num is not null and exists (select 1 from (values
        ('market_size', 1, 40), ('tech_market_size', 0, 20), ('market_cycle_hours', 0.25, 168), ('market_markup_percent', 50, 300),
        ('sell_percent', 0, 100), ('income_percent', 0, 20), ('income_hour_utc', 0, 23), ('max_cash', 0, 1000000000),
        ('min_roster', 11, 30), ('max_roster', 11, 60), ('initial_budget', 0, 1000000000), ('roster_size', 11, 40),
        ('auction_minutes', 1, 1440), ('auction_min_percent', 10, 99), ('auction_min_raise', 1, 100000000),
        ('out_of_position_penalty', 0, 100), ('max_players', 2, 20), ('season_matchdays', 1, 60)) r(key, lo, hi)
        where r.key = k and v_num between r.lo and r.hi);
    end if;
    if v_ok is not true then raise exception 'ajustes_invalidos'; end if;
  end loop;
  v_new := public._cfg_defaults() || (select settings from public.leagues where id = p_league) || p_settings;
  if (v_new->>'min_roster')::integer > (v_new->>'max_roster')::integer
     or (v_new->>'roster_size')::integer > (v_new->>'max_roster')::integer
     or (v_new->>'roster_size')::integer < (v_new->>'min_roster')::integer
     or (select coalesce(sum(value::integer), 0) from jsonb_each_text(v_new->'min_per_position')) > (v_new->>'roster_size')::integer
  then raise exception 'ajustes_invalidos'; end if;
  update public.leagues set settings = settings || p_settings,
         market_next_at = case when p_settings ? 'market_cycle_hours' or p_settings ? 'market_enabled' then now() else market_next_at end
   where id = p_league;
end $$;

create or replace function public.admin_update_league_settings(p_league uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  perform public._apply_settings(p_league, p_settings);
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'league_settings', null, jsonb_build_object('liga', p_league, 'ajustes', p_settings));
end $$;

create function public._is_owner(p_league uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_admin() or exists (select 1 from public.leagues where id = p_league and created_by = (select auth.uid()));
$$;

create function public.league_update_settings(p_league uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  perform public._apply_settings(p_league, p_settings);
end $$;

-- ===== Unirse =====
create function public._join(p_league uuid, p_name text, p_uid uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb; v_id uuid; v_lname text;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 then raise exception 'nombre_invalido'; end if;
  perform pg_advisory_xact_lock(hashtext(p_league::text));
  select name into v_lname from public.leagues where id = p_league and status = 'open';
  if v_lname is null then raise exception 'liga_no_disponible'; end if;
  if exists (select 1 from public.squads where league_id = p_league and user_id = p_uid) then raise exception 'ya_tienes_equipo'; end if;
  v_cfg := public._league_cfg(p_league);
  if (select count(*) from public.squads where league_id = p_league) >= (v_cfg->>'max_players')::integer then raise exception 'liga_llena'; end if;
  insert into public.squads (league_id, user_id, name, budget) values (p_league, p_uid, btrim(p_name), 0) returning id into v_id;
  perform public._log_tx(v_id, 'initial', (v_cfg->>'initial_budget')::bigint, null, null, 'Presupuesto inicial', 'initial');
  perform public._deal_roster(v_id, p_league, (v_cfg->>'roster_size')::integer, v_cfg->'min_per_position');
  perform public._auto_lineup(v_id);
  perform public._notify_league(p_league, p_uid, 'member_joined', v_lname || ': nuevo participante',
    btrim(p_name) || ' se ha unido a la liga.', '/liga/' || p_league || '/clasificacion');
  return v_id;
end $$;

create or replace function public.create_squad(p_league uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not exists (select 1 from public.leagues where id = p_league and status = 'open') then raise exception 'liga_no_disponible'; end if;
  if not exists (select 1 from public.leagues where id = p_league and (join_mode = 'open' or created_by = v_uid))
     and not public.is_admin() then raise exception 'necesitas_codigo'; end if;
  return public._join(p_league, p_name, v_uid);
end $$;

create function public.join_league(p_code text, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_league uuid;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  select id into v_league from public.leagues where invite_code = upper(btrim(coalesce(p_code, '')));
  if v_league is null then raise exception 'codigo_invalido'; end if;
  perform public._join(v_league, p_name, (select auth.uid()));
  return v_league;
end $$;

create function public.create_league(p_name text, p_settings jsonb, p_squad_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 40 then raise exception 'nombre_invalido'; end if;
  if not public.is_admin() and (select count(*) from public.leagues where created_by = v_uid) >= 5 then raise exception 'demasiadas_ligas'; end if;
  insert into public.leagues (name, created_by, join_mode) values (btrim(p_name), v_uid, 'code') returning id into v_id;
  perform public._apply_settings(v_id, coalesce(p_settings, '{}'::jsonb));
  perform public._join(v_id, p_squad_name, v_uid);
  return v_id;
end $$;

-- ===== Gestión por el creador =====
create function public.league_regenerate_code(p_league uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare v text;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  v := public._new_code();
  update public.leagues set invite_code = v where id = p_league;
  return v;
end $$;

create function public.league_set_status(p_league uuid, p_status text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  if p_status not in ('open', 'closed') then raise exception 'ajustes_invalidos'; end if;
  update public.leagues set status = p_status where id = p_league;
end $$;

create function public.league_kick(p_league uuid, p_squad uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_user uuid; v_lname text;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  select user_id into v_user from public.squads where id = p_squad and league_id = p_league;
  if v_user is null then raise exception 'equipo_no_existe'; end if;
  if v_user = (select auth.uid()) then raise exception 'usa_salir'; end if;
  select name into v_lname from public.leagues where id = p_league;
  delete from public.squads where id = p_squad;
  perform public._notify(v_user, p_league, 'kicked', v_lname || ': te han expulsado', 'El creador te ha quitado de la liga. Tus cartas han vuelto al fondo libre.', '/ligas');
end $$;

create function public.league_leave(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  delete from public.squads where league_id = p_league and user_id = (select auth.uid());
  if not found then raise exception 'no_eres_miembro'; end if;
end $$;

create function public.league_delete(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  delete from public.leagues where id = p_league;
end $$;

-- ===== Lectura =====
create or replace function public.open_leagues() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', l.id, 'name', l.name, 'status', l.status,
            'initial_budget', (l.settings->>'initial_budget')::bigint,
            'roster_size', (l.settings->>'roster_size')::integer,
            'squads', (select count(*) from public.squads s where s.league_id = l.id),
            'max_players', (public._cfg_defaults() || l.settings)->>'max_players',
            'is_owner', l.created_by = v_uid,
            'my_squad', (select s.id from public.squads s where s.league_id = l.id and s.user_id = v_uid)
          ) order by l.created_at), '[]'::jsonb)
            from public.leagues l
           where public.is_admin() or l.created_by = v_uid
              or exists (select 1 from public.squads s where s.league_id = l.id and s.user_id = v_uid)
              or (l.join_mode = 'open' and l.status = 'open'));
end $$;

create or replace function public.league_detail(p_league uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid()); v_member boolean;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  v_member := exists (select 1 from public.squads where league_id = p_league and user_id = v_uid);
  if not public._is_owner(p_league) and not v_member
     and not exists (select 1 from public.leagues where id = p_league and status = 'open' and join_mode = 'open') then
    raise exception 'no_es_tuyo'; end if;
  return (select jsonb_build_object(
    'league', jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status,
                                 'initial_budget', (l.settings->>'initial_budget')::bigint,
                                 'roster_size', (l.settings->>'roster_size')::integer,
                                 'invite_code', case when v_member or public._is_owner(l.id) then l.invite_code end,
                                 'is_owner', public._is_owner(l.id),
                                 'cfg', public._league_cfg(l.id)),
    'my_squad', (select s.id from public.squads s where s.league_id = l.id and s.user_id = v_uid),
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
                  'squad_id', s.id, 'squad_name', s.name, 'player', u.display_name, 'is_me', s.user_id = v_uid,
                  'cards', (select count(*) from public.squad_cards sc where sc.squad_id = s.id),
                  'team_value', (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id)
                ) order by s.created_at), '[]'::jsonb)
                  from public.squads s join public.users_profiles u on u.id = s.user_id where s.league_id = l.id),
    'cards_owned', (select count(*) from public.squad_cards where league_id = l.id),
    'cards_free',  (select count(*) from public.cards c where c.is_playable and c.is_active and c.in_ready_team
                       and not exists (select 1 from public.squad_cards o where o.league_id = l.id and o.card_id = c.id)))
    from public.leagues l where l.id = p_league);
end $$;

-- Clasificación: los puntos se llenarán con los partidos (Fase 7); mientras tanto se ordena por valor del equipo.
create function public.league_standings(p_league uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._my_squad_in(p_league);
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.points desc, t.team_value desc, t.squad_name), '[]'::jsonb)
    from (select s.id as squad_id, s.name as squad_name, u.display_name as player, s.user_id = (select auth.uid()) as is_me,
                 0 as points, s.budget,
                 (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id) as team_value
            from public.squads s join public.users_profiles u on u.id = s.user_id where s.league_id = p_league) t);
end $$;

revoke execute on function
  public._new_code(), public._apply_settings(uuid, jsonb), public._is_owner(uuid), public._join(uuid, text, uuid),
  public.league_update_settings(uuid, jsonb), public.join_league(text, text), public.create_league(text, jsonb, text),
  public.league_regenerate_code(uuid), public.league_set_status(uuid, text), public.league_kick(uuid, uuid),
  public.league_leave(uuid), public.league_delete(uuid), public.league_standings(uuid)
from public, anon, authenticated;
grant execute on function
  public.league_update_settings(uuid, jsonb), public.join_league(text, text), public.create_league(text, jsonb, text),
  public.league_regenerate_code(uuid), public.league_set_status(uuid, text), public.league_kick(uuid, uuid),
  public.league_leave(uuid), public.league_delete(uuid), public.league_standings(uuid)
to authenticated;
