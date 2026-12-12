-- Fase 9: panel de administración, experiencia por partido y actualización en directo de Partidos.

-- ===== Tiempo real de Partidos para todos los miembros de la liga =====
create policy matches_select on public.matches for select to authenticated using (public.is_league_member(league_id));
create policy matchdays_select on public.matchdays for select to authenticated using (public.is_league_member(league_id));
grant select on public.matches, public.matchdays to authenticated;
alter table public.matches replica identity full;
alter table public.matchdays replica identity full;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.matches;
    alter publication supabase_realtime add table public.matchdays;
  end if;
end $$;

-- ===== Experiencia: los titulares que juegan ganan experiencia (100 por nivel, máximo nivel 99) =====
create or replace function public._cfg_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'market_enabled', true, 'market_size', 12, 'market_cycle_hours', 12, 'market_markup_percent', 100,
    'market_rarity_weights', jsonb_build_object('common', 45, 'uncommon', 28, 'rare', 15, 'epic', 8, 'legendary', 3.5, 'mythic', 0.5),
    'tech_market_size', 8, 'sell_percent', 70,
    'income_percent', 2, 'income_hour_utc', 6, 'max_cash', 0,
    'min_roster', 11, 'max_roster', 30,
    'auction_minutes', 15, 'auction_min_percent', 50, 'auction_min_raise', 10000, 'out_of_position_penalty', 10,
    'max_players', 8, 'season_matchdays', 10, 'matchday_hours', 24,
    'scoring', jsonb_build_object(
      'appearance', 2, 'goal_por', 10, 'goal_def', 8, 'goal_med', 6, 'goal_del', 5, 'assist', 3, 'save', 1, 'recovery', 0.5, 'key_pass', 1,
      'clean_sheet_por', 4, 'clean_sheet_def', 3, 'clean_sheet_med', 1, 'conceded', -1, 'yellow', -1, 'red', -3, 'win', 2, 'xp_per_match', 25));
$$;

create or replace function public._score_match(p_match uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; s jsonb; pen numeric; p_md uuid;
begin
  select league_id, matchday_id into v_league, p_md from public.matches where id = p_match;
  s := public._scoring(v_league);
  pen := (public._league_cfg(v_league)->>'out_of_position_penalty')::numeric;
  insert into public.fantasy_points (match_id, squad_id, card_id, league_id, matchday_id, points, breakdown, slot_position)
  select q.match_id, q.squad_id, q.card_id, v_league, p_md, (select sum(value::numeric) from jsonb_each_text(q.br)), q.br, q.sp
    from (select mp.match_id, sq.id as squad_id, mp.card_id, x.sp,
                 jsonb_build_object(
                   'appearance', (s->>'appearance')::numeric,
                   'goals', mp.goals * coalesce((s->>('goal_' || lower(mp.position)))::numeric, 0),
                   'assists', mp.assists * (s->>'assist')::numeric,
                   'saves', mp.saves * (s->>'save')::numeric,
                   'recoveries', mp.recoveries * (s->>'recovery')::numeric,
                   'key_passes', mp.key_passes * (s->>'key_pass')::numeric,
                   'clean_sheet', case when mp.conceded = 0 then coalesce((s->>('clean_sheet_' || lower(mp.position)))::numeric, 0) else 0 end,
                   'conceded', case when mp.position in ('POR', 'DEF') then mp.conceded * (s->>'conceded')::numeric else 0 end,
                   'yellow', mp.yellow * (s->>'yellow')::numeric, 'red', mp.red * (s->>'red')::numeric,
                   'win', case when (mp.side = 'home' and ma.home_goals > ma.away_goals) or (mp.side = 'away' and ma.away_goals > ma.home_goals) then (s->>'win')::numeric else 0 end,
                   'out_of_position', case when x.sp <> mp.position then -pen else 0 end) as br
            from public.match_players mp
            join public.matches ma on ma.id = mp.match_id and ma.id = p_match
            join public.squad_cards sc on sc.league_id = v_league and sc.card_id = mp.card_id
            join public.squad_lineup lu on lu.squad_card_id = sc.id
            join public.squads sq on sq.id = sc.squad_id
            cross join lateral (select public.slot_position(sq.formation, lu.slot) as sp) x) q;
  update public.squad_cards sc set matches_played = sc.matches_played + 1, goals = sc.goals + mp.goals, assists = sc.assists + mp.assists,
         saves = sc.saves + mp.saves, fantasy_points = sc.fantasy_points + round(fp.points)::integer,
         xp = sc.xp + greatest(0, (s->>'xp_per_match')::integer),
         level = least(99, 1 + (sc.xp + greatest(0, (s->>'xp_per_match')::integer)) / 100)
    from public.fantasy_points fp join public.match_players mp on mp.match_id = fp.match_id and mp.card_id = fp.card_id
   where fp.match_id = p_match and sc.squad_id = fp.squad_id and sc.card_id = fp.card_id;
end $$;

-- ===== Utilidades de administración =====
create function public._admin_log(p_action text, p_details jsonb) returns void
language sql security definer set search_path = '' as $$
  insert into public.admin_audit_logs (admin_id, action, target_id, details) values ((select auth.uid()), p_action, null, coalesce(p_details, '{}'::jsonb));
$$;

create function public.admin_stats() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  return jsonb_build_object(
    'users', (select coalesce(jsonb_object_agg(status, n), '{}'::jsonb) from (select status, count(*) n from public.users_profiles group by status) u),
    'leagues', (select count(*) from public.leagues),
    'seasons_running', (select count(*) from public.leagues where season_status = 'running'),
    'matches_played', (select count(*) from public.matches where status = 'played'),
    'matches_pending', (select count(*) from public.matches where status = 'scheduled'),
    'cards', (select count(*) from public.cards where is_active), 'cards_manual', (select count(*) from public.cards where source = 'manual'),
    'teams', (select count(*) from public.official_teams where is_ready and is_active),
    'audit_last_24h', (select count(*) from public.admin_audit_logs where created_at > now() - interval '24 hours'));
end $$;

create function public.admin_leagues() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
    'id', l.id, 'name', l.name, 'status', l.status, 'season_status', l.season_status, 'created_at', l.created_at,
    'owner', (select display_name from public.users_profiles where id = l.created_by),
    'members', (select coalesce(jsonb_agg(jsonb_build_object('squad_id', s.id, 'squad_name', s.name, 'player', u.display_name, 'budget', s.budget) order by s.created_at), '[]'::jsonb)
                  from public.squads s join public.users_profiles u on u.id = s.user_id where s.league_id = l.id),
    'matchdays_total', (select count(*) from public.matchdays d where d.league_id = l.id),
    'matchdays_played', (select count(*) from public.matchdays d where d.league_id = l.id and d.status = 'played')) order by l.created_at desc), '[]'::jsonb)
    from public.leagues l);
end $$;

create function public.admin_delete_league(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_name text;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  select name into v_name from public.leagues where id = p_league;
  if v_name is null then raise exception 'liga_no_disponible'; end if;
  delete from public.leagues where id = p_league;
  perform public._admin_log('league_delete', jsonb_build_object('liga', p_league, 'nombre', v_name));
end $$;

-- Reinicia la temporada: borra jornadas, partidos y puntos; los equipos, el dinero, los niveles y las técnicas se conservan.
create function public.admin_reset_season(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  delete from public.matchdays where league_id = p_league;
  update public.leagues set season_status = 'not_started', season_started_at = null where id = p_league;
  update public.squad_cards set matches_played = 0, goals = 0, assists = 0, saves = 0, fantasy_points = 0 where league_id = p_league;
  update public.league_card_state set matches_played = 0, goals = 0, assists = 0, saves = 0, fantasy_points = 0 where league_id = p_league;
  perform public._admin_log('season_reset', jsonb_build_object('liga', p_league));
end $$;

create function public.admin_adjust_budget(p_squad uuid, p_amount bigint, p_note text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000000000 then raise exception 'importe_invalido'; end if;
  if not exists (select 1 from public.squads where id = p_squad) then raise exception 'equipo_no_existe'; end if;
  perform public._log_tx(p_squad, 'adjustment', p_amount, null, null, coalesce(nullif(btrim(p_note), ''), 'Ajuste del administrador'), null);
  perform public._admin_log('budget_adjust', jsonb_build_object('equipo', p_squad, 'importe', p_amount, 'nota', p_note));
end $$;

-- Cambia nivel y experiencia de una carta en una liga (tenga dueño o esté libre).
create function public.admin_set_card_level(p_league uuid, p_card integer, p_level integer, p_xp integer default 0) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_level not between 1 and 99 or p_xp < 0 then raise exception 'importe_invalido'; end if;
  if not exists (select 1 from public.cards where id = p_card and is_playable) then raise exception 'carta_no_existe'; end if;
  if exists (select 1 from public.squad_cards where league_id = p_league and card_id = p_card) then
    update public.squad_cards set level = p_level, xp = p_xp where league_id = p_league and card_id = p_card;
  else
    insert into public.league_card_state (league_id, card_id, level, xp, techniques)
    values (p_league, p_card, p_level, p_xp, coalesce((
      select jsonb_agg(jsonb_build_object('slot', r.rn, 'technique_id', r.technique_id))
        from (select l.technique_id, row_number() over (order by random()) rn
                from public.card_learnsets l join public.techniques t on t.id = l.technique_id and t.is_learnable and t.is_active
               where l.card_id = p_card limit (1 + floor(random() * 4))::integer) r), '[]'::jsonb))
    on conflict (league_id, card_id) do update set level = excluded.level, xp = excluded.xp, updated_at = now();
  end if;
  perform public._admin_log('card_level', jsonb_build_object('liga', p_league, 'carta', p_card, 'nivel', p_level, 'xp', p_xp));
end $$;

-- ===== Catálogo manual =====
create function public.admin_create_team(p_name text, p_image text default null) returns text
language plpgsql security definer set search_path = '' as $$
declare v_id text;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 60 then raise exception 'nombre_invalido'; end if;
  if exists (select 1 from public.official_teams where lower(name) = lower(btrim(p_name))) then raise exception 'equipo_ya_existe'; end if;
  v_id := 'manual-' || regexp_replace(lower(btrim(p_name)), '[^a-z0-9]+', '-', 'g') || '-' || substr(md5(random()::text), 1, 4);
  insert into public.official_teams (id, name, image_url) values (v_id, btrim(p_name), nullif(btrim(p_image), ''));
  perform public.recompute_catalog();
  perform public._admin_log('team_create', jsonb_build_object('equipo', v_id, 'nombre', p_name));
  return v_id;
end $$;

create function public.admin_set_team_member(p_team text, p_card integer, p_member boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from public.official_teams where id = p_team) then raise exception 'equipo_no_existe'; end if;
  if not exists (select 1 from public.cards where id = p_card) then raise exception 'carta_no_existe'; end if;
  if p_member then insert into public.official_team_cards (team_id, card_id) values (p_team, p_card) on conflict do nothing;
  else delete from public.official_team_cards where team_id = p_team and card_id = p_card; end if;
  perform public.recompute_catalog();
  perform public._admin_log('team_member', jsonb_build_object('equipo', p_team, 'carta', p_card, 'miembro', p_member));
end $$;

-- Crea una carta (o una versión nueva de un personaje existente, indicando otra carta suya en p_like_card).
create function public.admin_create_card(
  p_name text, p_position text, p_element text, p_game text, p_team text, p_image text, p_stats jsonb,
  p_like_card integer default null, p_nickname text default null, p_learn text[] default '{}', p_rarity text default null, p_value bigint default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_id integer; v_char text; k text; v_total integer := 0; v_stat integer; v_tname text;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 80 then raise exception 'nombre_invalido'; end if;
  if p_position not in ('POR', 'DEF', 'MED', 'DEL') or p_element not in ('fire', 'forest', 'mountain', 'wind') then raise exception 'datos_invalidos'; end if;
  if not exists (select 1 from public.games where code = p_game) then raise exception 'datos_invalidos'; end if;
  if p_stats is null or jsonb_typeof(p_stats) <> 'object' then raise exception 'datos_invalidos'; end if;
  foreach k in array array['power', 'control', 'technique', 'pressure', 'physical', 'agility', 'intelligence'] loop
    if jsonb_typeof(p_stats->k) <> 'number' then raise exception 'datos_invalidos'; end if;
    v_stat := (p_stats->>k)::integer;
    if v_stat not between 1 and 999 then raise exception 'datos_invalidos'; end if;
    v_total := v_total + v_stat;
  end loop;
  if p_team is not null then
    select name into v_tname from public.official_teams where id = p_team;
    if v_tname is null then raise exception 'equipo_no_existe'; end if;
  end if;
  if p_rarity is not null and not exists (select 1 from public.rarities where id = p_rarity) then raise exception 'rareza_no_existe'; end if;
  if p_value is not null and p_value < 0 then raise exception 'valor_invalido'; end if;
  if exists (select 1 from unnest(coalesce(p_learn, '{}')) x where not exists (select 1 from public.techniques t where t.id = x)) then raise exception 'tecnica_no_existe'; end if;

  select greatest(9000000, coalesce(max(id), 0) + 1) into v_id from public.cards where id >= 9000000;
  if p_like_card is not null then
    select character_id into v_char from public.cards where id = p_like_card;
    if v_char is null then raise exception 'carta_no_existe'; end if;
  else
    v_char := 'manual-' || v_id;
    insert into public.characters (id, name) values (v_char, btrim(p_name));
  end if;
  insert into public.cards (id, character_id, game_code, name, nickname, image_url, position, element, team_main, is_playable, is_active, source)
  values (v_id, v_char, p_game, btrim(p_name), nullif(btrim(p_nickname), ''), nullif(btrim(p_image), ''), p_position, p_element, v_tname, true, true, 'manual');
  insert into public.card_statistics (card_id, power, control, technique, pressure, physical, agility, intelligence, total)
  values (v_id, (p_stats->>'power')::int, (p_stats->>'control')::int, (p_stats->>'technique')::int, (p_stats->>'pressure')::int,
          (p_stats->>'physical')::int, (p_stats->>'agility')::int, (p_stats->>'intelligence')::int, v_total);
  if p_team is not null then insert into public.official_team_cards (team_id, card_id) values (p_team, v_id); end if;
  insert into public.card_learnsets (card_id, technique_id) select v_id, x from unnest(coalesce(p_learn, '{}')) x on conflict do nothing;
  perform public.recompute_catalog();
  if p_rarity is not null or p_value is not null then perform public.admin_update_card(v_id, p_rarity, p_value, null); end if;
  perform public._admin_log('card_create', jsonb_build_object('carta', v_id, 'nombre', p_name, 'equipo', p_team, 'version_de', p_like_card));
  return v_id;
end $$;

create function public.admin_set_learnset(p_card integer, p_techniques text[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from public.cards where id = p_card) then raise exception 'carta_no_existe'; end if;
  if exists (select 1 from unnest(coalesce(p_techniques, '{}')) x where not exists (select 1 from public.techniques t where t.id = x)) then raise exception 'tecnica_no_existe'; end if;
  delete from public.card_learnsets where card_id = p_card;
  insert into public.card_learnsets (card_id, technique_id) select p_card, x from unnest(coalesce(p_techniques, '{}')) x on conflict do nothing;
  perform public._admin_log('learnset_set', jsonb_build_object('carta', p_card, 'tecnicas', p_techniques));
end $$;

create function public.admin_update_technique(p_id text, p_price bigint default null, p_learnable boolean default null, p_active boolean default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_price is not null and p_price < 0 then raise exception 'valor_invalido'; end if;
  update public.techniques set price = coalesce(p_price, price), price_locked = price_locked or p_price is not null,
         is_learnable = coalesce(p_learnable, is_learnable), is_active = coalesce(p_active, is_active) where id = p_id;
  if not found then raise exception 'tecnica_no_existe'; end if;
  perform public._admin_log('technique_update', jsonb_build_object('tecnica', p_id, 'precio', p_price, 'aprendible', p_learnable, 'activa', p_active));
end $$;

-- ===== Auditoría =====
create function public.admin_audit(p_limit integer default 50, p_offset integer default 0, p_action text default null) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  return jsonb_build_object(
    'total', (select count(*) from public.admin_audit_logs where p_action is null or action = p_action),
    'actions', (select coalesce(jsonb_agg(distinct action), '[]'::jsonb) from public.admin_audit_logs),
    'rows', (select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'created_at', a.created_at, 'action', a.action, 'details', a.details,
                'admin', (select display_name from public.users_profiles where id = a.admin_id)) order by a.id desc), '[]'::jsonb)
              from (select * from public.admin_audit_logs where p_action is null or action = p_action order by id desc
                     limit least(greatest(p_limit, 1), 200) offset greatest(p_offset, 0)) a));
end $$;

revoke execute on function
  public._score_match(uuid), public._admin_log(text, jsonb), public.admin_stats(), public.admin_leagues(), public.admin_delete_league(uuid),
  public.admin_reset_season(uuid), public.admin_adjust_budget(uuid, bigint, text), public.admin_set_card_level(uuid, integer, integer, integer),
  public.admin_create_team(text, text), public.admin_set_team_member(text, integer, boolean),
  public.admin_create_card(text, text, text, text, text, text, jsonb, integer, text, text[], text, bigint),
  public.admin_set_learnset(integer, text[]), public.admin_update_technique(text, bigint, boolean, boolean), public.admin_audit(integer, integer, text)
from public, anon, authenticated;
grant execute on function
  public.admin_stats(), public.admin_leagues(), public.admin_delete_league(uuid), public.admin_reset_season(uuid),
  public.admin_adjust_budget(uuid, bigint, text), public.admin_set_card_level(uuid, integer, integer, integer),
  public.admin_create_team(text, text), public.admin_set_team_member(text, integer, boolean),
  public.admin_create_card(text, text, text, text, text, text, jsonb, integer, text, text[], text, bigint),
  public.admin_set_learnset(integer, text[]), public.admin_update_technique(text, bigint, boolean, boolean), public.admin_audit(integer, integer, text)
to authenticated;
