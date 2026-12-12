-- Fase 7: motor de simulación, calendario de jornadas, estadísticas y puntuación Fantasy.

alter table public.leagues add column season_status text not null default 'not_started' check (season_status in ('not_started', 'running', 'finished'));
alter table public.leagues add column season_started_at timestamptz;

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
      'clean_sheet_por', 4, 'clean_sheet_def', 3, 'clean_sheet_med', 1, 'conceded', -1, 'yellow', -1, 'red', -3, 'win', 2));
$$;

create or replace function public._apply_settings(p_league uuid, p_settings jsonb) returns void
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
    elsif k = 'scoring' then
      v_ok := jsonb_typeof(v) = 'object'
        and not exists (select 1 from jsonb_each(v) e where e.key not in (select jsonb_object_keys(public._cfg_defaults()->'scoring'))
                        or case when jsonb_typeof(e.value) = 'number' then not ((e.value #>> '{}')::numeric between -50 and 50) else true end);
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
        ('out_of_position_penalty', 0, 100), ('max_players', 2, 20), ('season_matchdays', 1, 60), ('matchday_hours', 0.1, 168)) r(key, lo, hi)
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

create or replace function public._join(p_league uuid, p_name text, p_uid uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb; v_id uuid; v_lname text;
begin
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 then raise exception 'nombre_invalido'; end if;
  perform pg_advisory_xact_lock(hashtext(p_league::text));
  select name into v_lname from public.leagues where id = p_league and status = 'open';
  if v_lname is null then raise exception 'liga_no_disponible'; end if;
  if (select season_status from public.leagues where id = p_league) <> 'not_started' then raise exception 'temporada_empezada'; end if;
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

-- Puntuación efectiva de una liga: los valores por defecto con los cambios del creador.
create function public._scoring(p_league uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select (public._cfg_defaults()->'scoring') || coalesce((select settings->'scoring' from public.leagues where id = p_league), '{}'::jsonb);
$$;

-- ===== Tablas =====
create table public.matchdays (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null references public.leagues (id) on delete cascade,
  number       integer not null check (number >= 1),
  scheduled_at timestamptz not null,
  status       text not null default 'scheduled' check (status in ('scheduled', 'played')),
  played_at    timestamptz,
  unique (league_id, number)
);
create table public.matches (
  id             uuid primary key default gen_random_uuid(),
  league_id      uuid not null references public.leagues (id) on delete cascade,
  matchday_id    uuid not null references public.matchdays (id) on delete cascade,
  home_team      text not null references public.official_teams (id),
  away_team      text not null references public.official_teams (id),
  home_name      text not null, away_name text not null,
  home_formation text not null, away_formation text not null,
  home_goals     integer not null default 0, away_goals integer not null default 0,
  created_at     timestamptz not null default now()
);
create index matches_md_idx on public.matches (matchday_id);
create table public.match_players (
  match_id    uuid not null references public.matches (id) on delete cascade,
  card_id     integer not null references public.cards (id),
  side        text not null check (side in ('home', 'away')),
  position    text not null,
  rating      numeric not null default 1,
  goals integer not null default 0, assists integer not null default 0, saves integer not null default 0,
  shots integer not null default 0, recoveries integer not null default 0, key_passes integer not null default 0,
  fouls integer not null default 0, yellow integer not null default 0, red integer not null default 0, conceded integer not null default 0,
  primary key (match_id, card_id)
);
create table public.match_events (
  id       bigint generated always as identity primary key,
  match_id uuid not null references public.matches (id) on delete cascade,
  seq      integer not null,
  minute   integer not null,
  type     text not null check (type in ('kickoff', 'pass', 'dribble', 'recovery', 'shot', 'save', 'miss', 'goal', 'foul', 'yellow', 'red', 'halftime', 'fulltime')),
  side     text check (side in ('home', 'away')),
  card_id  integer references public.cards (id),
  card2_id integer references public.cards (id),
  text     text not null,
  unique (match_id, seq)
);
create table public.fantasy_points (
  match_id     uuid not null references public.matches (id) on delete cascade,
  squad_id     uuid not null references public.squads (id) on delete cascade,
  card_id      integer not null references public.cards (id),
  league_id    uuid not null references public.leagues (id) on delete cascade,
  matchday_id  uuid not null references public.matchdays (id) on delete cascade,
  points       numeric not null,
  breakdown    jsonb not null,
  slot_position text not null,
  primary key (match_id, squad_id, card_id)
);
create index fantasy_points_squad_idx on public.fantasy_points (squad_id);
alter table public.matchdays enable row level security;
alter table public.matches enable row level security;
alter table public.match_players enable row level security;
alter table public.match_events enable row level security;
alter table public.fantasy_points enable row level security;   -- sin políticas: se leen solo con las funciones de abajo

-- ===== Motor =====
create function public._ev(p_match uuid, p_minute integer, p_type text, p_side text, p_card integer, p_card2 integer, p_text text) returns void
language sql security definer set search_path = '' as $$
  insert into public.match_events (match_id, seq, minute, type, side, card_id, card2_id, text)
  select p_match, coalesce(max(seq), 0) + 1, p_minute, p_type, p_side, p_card, p_card2, p_text from public.match_events where match_id = p_match;
$$;

create function public._cname(p_card integer) returns text
language sql stable security definer set search_path = '' as $$ select coalesce(nickname, name) from public.cards where id = p_card; $$;

-- Elige al azar un jugador de ese lado entre las posiciones dadas (los pesos favorecen la primera posición).
create function public._pick(p_match uuid, p_side text, p_pos text[], p_exclude integer default null) returns integer
language sql security definer set search_path = '' as $$
  select card_id from public.match_players
   where match_id = p_match and side = p_side and (p_exclude is null or card_id <> p_exclude)
   order by (case when position = any(p_pos) then 0 else 1 end) + 0 * random(), -ln(1 - random()) / (case when position = p_pos[1] then 3.0 when position = any(p_pos) then 1.5 else 0.05 end)
   limit 1;
$$;

-- Once jugadores al azar de un equipo oficial, según la formación, sin repetir personaje en el partido.
create function public._sim_lineup(p_match uuid, p_side text, p_team text, p_form text) returns void
language plpgsql security definer set search_path = '' as $$
declare f record; v_pos text; v_need integer;
begin
  select * into f from public.formations where code = p_form;
  for v_pos, v_need in select * from (values ('POR', 1), ('DEF', f.defenders::integer), ('MED', f.midfielders::integer), ('DEL', f.forwards::integer)) v(p, n) loop
    insert into public.match_players (match_id, card_id, side, position, rating)
    select p_match, q.id, p_side, q.position, coalesce(public.card_rating(q.id, 1), 1)
      from (select distinct on (c.character_id) c.id, c.position, c.character_id
              from public.official_team_cards t join public.cards c on c.id = t.card_id
             where t.team_id = p_team and c.is_playable and c.is_active and c.position = v_pos
               and not exists (select 1 from public.match_players mp join public.cards c2 on c2.id = mp.card_id
                                where mp.match_id = p_match and c2.character_id = c.character_id)
             order by c.character_id, random()) q
     order by random() limit v_need;
  end loop;
  insert into public.match_players (match_id, card_id, side, position, rating)
  select p_match, q.id, p_side, q.position, coalesce(public.card_rating(q.id, 1), 1)
    from (select distinct on (c.character_id) c.id, c.position, c.character_id
            from public.official_team_cards t join public.cards c on c.id = t.card_id
           where t.team_id = p_team and c.is_playable and c.is_active and c.position <> 'POR'
             and not exists (select 1 from public.match_players mp where mp.match_id = p_match and mp.card_id = c.id)
             and not exists (select 1 from public.match_players mp join public.cards c2 on c2.id = mp.card_id
                              where mp.match_id = p_match and c2.character_id = c.character_id)
           order by c.character_id, random()) q
   order by random() limit greatest(0, 11 - (select count(*) from public.match_players where match_id = p_match and side = p_side))::integer;
end $$;

create function public._sim_match(p_league uuid, p_md uuid, p_home text, p_away text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m uuid := gen_random_uuid(); fh text; fa text; hname text; aname text;
  gh integer := 0; ga integer := 0; ph integer; mn integer; ht boolean := false;
  atk_h numeric; atk_a numeric; def_h numeric; def_a numeric; mid_h numeric; mid_a numeric;
  att text; dfn text; r_att numeric; r_dfn numeric; p numeric; a1 integer; a2 integer; d1 integer; shooter integer; assist integer; gk integer;
begin
  select name into hname from public.official_teams where id = p_home;
  select name into aname from public.official_teams where id = p_away;
  select code into fh from public.formations order by random() limit 1;
  select code into fa from public.formations order by random() limit 1;
  insert into public.matches (id, league_id, matchday_id, home_team, away_team, home_name, away_name, home_formation, away_formation)
  values (m, p_league, p_md, p_home, p_away, hname, aname, fh, fa);
  perform public._sim_lineup(m, 'home', p_home, fh);
  perform public._sim_lineup(m, 'away', p_away, fa);
  select coalesce(avg(rating) filter (where position in ('MED', 'DEL')), 600), coalesce(avg(rating) filter (where position in ('DEF', 'MED')), 600), coalesce(avg(rating) filter (where position = 'MED'), 600)
    into atk_h, def_h, mid_h from public.match_players where match_id = m and side = 'home';
  select coalesce(avg(rating) filter (where position in ('MED', 'DEL')), 600), coalesce(avg(rating) filter (where position in ('DEF', 'MED')), 600), coalesce(avg(rating) filter (where position = 'MED'), 600)
    into atk_a, def_a, mid_a from public.match_players where match_id = m and side = 'away';

  perform public._ev(m, 0, 'kickoff', null, null, null, 'Comienza el partido: ' || hname || ' contra ' || aname || '.');
  for ph in 1..30 loop
    mn := ph * 3;
    if mn > 45 and not ht then perform public._ev(m, 45, 'halftime', null, null, null, 'Descanso: ' || gh || '-' || ga || '.'); ht := true; end if;
    if random() < mid_h / (mid_h + mid_a) then att := 'home'; dfn := 'away'; r_att := atk_h; r_dfn := def_a;
    else att := 'away'; dfn := 'home'; r_att := atk_a; r_dfn := def_h; end if;

    a1 := public._pick(m, att, array['MED', 'DEF']);
    perform public._ev(m, mn, 'pass', att, a1, null, public._cname(a1) || ' inicia la jugada.');
    if random() < 0.12 then       -- falta
      d1 := public._pick(m, dfn, array['DEF', 'MED']);
      update public.match_players set fouls = fouls + 1 where match_id = m and card_id = d1;
      perform public._ev(m, mn, 'foul', dfn, d1, a1, 'Falta de ' || public._cname(d1) || ' sobre ' || public._cname(a1) || '.');
      if random() < 0.12 then
        update public.match_players set yellow = yellow + 1 where match_id = m and card_id = d1;
        perform public._ev(m, mn, 'yellow', dfn, d1, null, 'Tarjeta amarilla para ' || public._cname(d1) || '.');
      elsif random() < 0.012 then
        update public.match_players set red = red + 1 where match_id = m and card_id = d1;
        perform public._ev(m, mn, 'red', dfn, d1, null, 'Tarjeta roja para ' || public._cname(d1) || '.');
      end if;
      continue;
    end if;
    a2 := public._pick(m, att, array['DEL', 'MED']);
    d1 := public._pick(m, dfn, array['DEF', 'MED']);
    if random() < 0.5 then
      if random() < 0.5 + 1.5 * (r_att - r_dfn) / (r_att + r_dfn) then
        perform public._ev(m, mn, 'dribble', att, a2, d1, public._cname(a2) || ' regatea a ' || public._cname(d1) || '.');
      else
        update public.match_players set recoveries = recoveries + 1 where match_id = m and card_id = d1;
        perform public._ev(m, mn, 'recovery', dfn, d1, a2, public._cname(d1) || ' recupera el balón ante ' || public._cname(a2) || '.');
        continue;
      end if;
    end if;
    p := least(0.7, greatest(0.1, 0.35 + 2.0 * (r_att - r_dfn) / (r_att + r_dfn)));
    continue when random() > p;

    shooter := public._pick(m, att, array['DEL', 'MED']);
    assist := case when random() < 0.6 then public._pick(m, att, array['MED', 'DEL'], shooter) end;
    gk := coalesce(public._pick(m, dfn, array['POR']), d1);
    update public.match_players set shots = shots + 1 where match_id = m and card_id = shooter;
    perform public._ev(m, mn, 'shot', att, shooter, assist, public._cname(shooter) || ' dispara a puerta' ||
      case when assist is not null then ', tras pase de ' || public._cname(assist) else '' end || '.');
    if random() < least(0.6, greatest(0.08, 0.30 + 1.5 * (r_att - r_dfn) / (r_att + r_dfn))) then
      if att = 'home' then gh := gh + 1; else ga := ga + 1; end if;
      update public.match_players set goals = goals + 1 where match_id = m and card_id = shooter;
      if assist is not null then update public.match_players set assists = assists + 1 where match_id = m and card_id = assist; end if;
      perform public._ev(m, mn, 'goal', att, shooter, assist, '¡GOL de ' || public._cname(shooter) || '! ' || gh || '-' || ga || '.');
    else
      if assist is not null then update public.match_players set key_passes = key_passes + 1 where match_id = m and card_id = assist; end if;
      if random() < 0.55 then
        update public.match_players set saves = saves + 1 where match_id = m and card_id = gk;
        perform public._ev(m, mn, 'save', dfn, gk, shooter, public._cname(gk) || ' detiene el disparo de ' || public._cname(shooter) || '.');
      else
        perform public._ev(m, mn, 'miss', att, shooter, null, 'El disparo de ' || public._cname(shooter) || ' se va fuera.');
      end if;
    end if;
  end loop;
  perform public._ev(m, 90, 'fulltime', null, null, null, 'Final del partido: ' || hname || ' ' || gh || '-' || ga || ' ' || aname || '.');
  update public.matches set home_goals = gh, away_goals = ga where id = m;
  update public.match_players set conceded = case side when 'home' then ga else gh end where match_id = m;
  return m;
end $$;

-- Puntos Fantasy de una jornada: solo puntúan los titulares que estaban en la alineación de su dueño en ese momento.
create function public._score_matchday(p_md uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; s jsonb; pen numeric; v_num integer; r record; v_lname text;
begin
  select league_id, number into v_league, v_num from public.matchdays where id = p_md;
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
            join public.matches ma on ma.id = mp.match_id and ma.matchday_id = p_md
            join public.squad_cards sc on sc.league_id = v_league and sc.card_id = mp.card_id
            join public.squad_lineup lu on lu.squad_card_id = sc.id
            join public.squads sq on sq.id = sc.squad_id
            cross join lateral (select public.slot_position(sq.formation, lu.slot) as sp) x) q;
  update public.squad_cards sc set matches_played = sc.matches_played + 1, goals = sc.goals + mp.goals, assists = sc.assists + mp.assists,
         saves = sc.saves + mp.saves, fantasy_points = sc.fantasy_points + round(fp.points)::integer
    from public.fantasy_points fp join public.match_players mp on mp.match_id = fp.match_id and mp.card_id = fp.card_id
   where fp.matchday_id = p_md and sc.squad_id = fp.squad_id and sc.card_id = fp.card_id;
  select name into v_lname from public.leagues where id = v_league;
  for r in select s2.user_id, coalesce((select sum(points) from public.fantasy_points where matchday_id = p_md and squad_id = s2.id), 0) as pts
             from public.squads s2 where s2.league_id = v_league loop
    perform public._notify(r.user_id, v_league, 'matchday', v_lname || ': jornada ' || v_num || ' jugada',
      'Tu equipo ha sumado ' || round(r.pts, 1) || ' puntos.', '/liga/' || v_league || '/partidos');
  end loop;
end $$;

create function public._play_matchday(p_md uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare md record; v_teams text[]; i integer; v_extra text; v_lname text; v_top record;
begin
  select * into md from public.matchdays where id = p_md for update;
  if md.id is null or md.status <> 'scheduled' then return; end if;
  -- juegan los equipos oficiales de los titulares de la liga, emparejados al azar
  select coalesce(array_agg(team order by random()), '{}') into v_teams from (
    select distinct t.team_id as team
      from public.squads sq join public.squad_lineup lu on lu.squad_id = sq.id join public.squad_cards sc on sc.id = lu.squad_card_id
      join public.official_team_cards t on t.card_id = sc.card_id
      join public.official_teams ot on ot.id = t.team_id and ot.is_ready and ot.is_active
     where sq.league_id = md.league_id) q;
  if cardinality(v_teams) = 0 then
    select array_agg(id order by random()) into v_teams from (select id from public.official_teams where is_ready and is_active order by random() limit 2) z;
  end if;
  if cardinality(v_teams) % 2 = 1 then
    select id into v_extra from public.official_teams where is_ready and is_active and id <> all(v_teams) order by random() limit 1;
    v_teams := v_teams || v_extra;
  end if;
  for i in 1..cardinality(v_teams) / 2 loop
    perform public._sim_match(md.league_id, md.id, v_teams[2 * i - 1], v_teams[2 * i]);
  end loop;
  update public.matchdays set status = 'played', played_at = now() where id = p_md;
  perform public._score_matchday(p_md);
  if not exists (select 1 from public.matchdays where league_id = md.league_id and status = 'scheduled') then
    update public.leagues set season_status = 'finished' where id = md.league_id;
    select name into v_lname from public.leagues where id = md.league_id;
    select s.name, coalesce(sum(f.points), 0) as pts into v_top from public.squads s left join public.fantasy_points f on f.squad_id = s.id
     where s.league_id = md.league_id group by s.id, s.name order by coalesce(sum(f.points), 0) desc, s.name limit 1;
    perform public._notify_league(md.league_id, null, 'season_finished', v_lname || ': temporada terminada',
      'Campeón: ' || v_top.name || ' con ' || round(v_top.pts, 1) || ' puntos.', '/liga/' || md.league_id || '/clasificacion');
  end if;
end $$;

-- Juega las jornadas vencidas de una liga (lo llaman el flujo programado y la propia pantalla de Partidos).
create function public._sim_tick(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare md record;
begin
  if not exists (select 1 from public.leagues where id = p_league and season_status = 'running') then return; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  for md in select id from public.matchdays where league_id = p_league and status = 'scheduled' and scheduled_at <= now() order by number loop
    perform public._play_matchday(md.id);
  end loop;
end $$;

create or replace function public.league_tick_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare l record; n integer := 0;
begin
  for l in select id, status from public.leagues loop
    if l.status = 'open' then perform public._league_tick(l.id); end if;
    perform public._sim_tick(l.id);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ===== Acciones del creador =====
create function public.league_start_season(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb; v_lname text; i integer;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  select name into v_lname from public.leagues where id = p_league and season_status = 'not_started';
  if v_lname is null then raise exception 'temporada_empezada'; end if;
  if (select count(*) from public.squads where league_id = p_league) < 2 then raise exception 'faltan_equipos'; end if;
  v_cfg := public._league_cfg(p_league);
  for i in 1..(v_cfg->>'season_matchdays')::integer loop
    insert into public.matchdays (league_id, number, scheduled_at) values (p_league, i, now() + i * ((v_cfg->>'matchday_hours')::numeric * interval '1 hour'));
  end loop;
  update public.leagues set season_status = 'running', season_started_at = now() where id = p_league;
  perform public._notify_league(p_league, null, 'season_started', v_lname || ': empieza la temporada',
    (v_cfg->>'season_matchdays') || ' jornadas, una cada ' || (v_cfg->>'matchday_hours') || ' h. Revisa tu alineación.', '/liga/' || p_league || '/partidos');
end $$;

create function public.league_play_matchday_now(p_league uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare md record;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not public._is_owner(p_league) then raise exception 'solo_creador'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  select * into md from public.matchdays where league_id = p_league and status = 'scheduled' order by number limit 1;
  if md.id is null or not exists (select 1 from public.leagues where id = p_league and season_status = 'running') then raise exception 'sin_jornadas'; end if;
  perform public._play_matchday(md.id);
  return md.number;
end $$;

-- ===== Lectura =====
create function public.league_matchdays(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league);
begin
  perform public._sim_tick(p_league);
  return (select jsonb_build_object(
    'season_status', l.season_status, 'started_at', l.season_started_at,
    'matchdays', (select coalesce(jsonb_agg(jsonb_build_object(
        'number', d.number, 'status', d.status, 'scheduled_at', d.scheduled_at, 'played_at', d.played_at,
        'matches', (select count(*) from public.matches ma where ma.matchday_id = d.id),
        'my_points', (select sum(points) from public.fantasy_points f where f.matchday_id = d.id and f.squad_id = v_me)) order by d.number), '[]'::jsonb)
        from public.matchdays d where d.league_id = p_league))
    from public.leagues l where l.id = p_league);
end $$;

create function public.matchday_detail(p_league uuid, p_number integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league); v_md uuid;
begin
  select id into v_md from public.matchdays where league_id = p_league and number = p_number and status = 'played';
  if v_md is null then raise exception 'jornada_no_jugada'; end if;
  return jsonb_build_object(
    'number', p_number,
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('id', ma.id, 'home', ma.home_name, 'away', ma.away_name,
                  'home_goals', ma.home_goals, 'away_goals', ma.away_goals) order by ma.created_at), '[]'::jsonb) from public.matches ma where ma.matchday_id = v_md),
    'scores', (select coalesce(jsonb_agg(jsonb_build_object('squad_id', s.id, 'squad_name', s.name, 'is_me', s.id = v_me,
                  'points', coalesce((select sum(points) from public.fantasy_points f where f.matchday_id = v_md and f.squad_id = s.id), 0))
                  order by coalesce((select sum(points) from public.fantasy_points f where f.matchday_id = v_md and f.squad_id = s.id), 0) desc), '[]'::jsonb)
                from public.squads s where s.league_id = p_league),
    'mine', (select coalesce(jsonb_agg(jsonb_build_object('match_id', f.match_id, 'card_id', f.card_id, 'name', c.name, 'image_url', c.image_url,
                  'position', c.position, 'slot_position', f.slot_position, 'points', f.points, 'breakdown', f.breakdown) order by f.points desc), '[]'::jsonb)
               from public.fantasy_points f join public.cards c on c.id = f.card_id where f.matchday_id = v_md and f.squad_id = v_me));
end $$;

create function public.match_detail(p_match uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_league uuid;
begin
  select league_id into v_league from public.matches where id = p_match;
  if v_league is null then raise exception 'partido_no_existe'; end if;
  perform public._my_squad_in(v_league);
  return (select jsonb_build_object(
    'id', ma.id, 'home', ma.home_name, 'away', ma.away_name, 'home_goals', ma.home_goals, 'away_goals', ma.away_goals,
    'home_formation', ma.home_formation, 'away_formation', ma.away_formation,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('seq', e.seq, 'minute', e.minute, 'type', e.type, 'side', e.side,
                 'card_id', e.card_id, 'card2_id', e.card2_id, 'text', e.text) order by e.seq), '[]'::jsonb) from public.match_events e where e.match_id = ma.id),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('card_id', p.card_id, 'name', c.name, 'image_url', c.image_url, 'side', p.side,
                 'position', p.position, 'goals', p.goals, 'assists', p.assists, 'saves', p.saves, 'shots', p.shots, 'recoveries', p.recoveries,
                 'key_passes', p.key_passes, 'fouls', p.fouls, 'yellow', p.yellow, 'red', p.red, 'conceded', p.conceded)
                 order by p.side desc, array_position(array['POR', 'DEF', 'MED', 'DEL'], p.position)), '[]'::jsonb)
                from public.match_players p join public.cards c on c.id = p.card_id where p.match_id = ma.id))
    from public.matches ma where ma.id = p_match);
end $$;

create or replace function public.league_standings(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public._my_squad_in(p_league);
  perform public._sim_tick(p_league);
  return (select coalesce(jsonb_agg(to_jsonb(t) order by t.points desc, t.team_value desc, t.squad_name), '[]'::jsonb)
    from (select s.id as squad_id, s.name as squad_name, u.display_name as player, s.user_id = (select auth.uid()) as is_me,
                 coalesce((select sum(f.points) from public.fantasy_points f where f.squad_id = s.id), 0) as points,
                 coalesce((select sum(f.points) from public.fantasy_points f join public.matchdays d on d.id = f.matchday_id
                            where f.squad_id = s.id and d.number = (select max(number) from public.matchdays where league_id = p_league and status = 'played')), 0) as last_points,
                 s.budget,
                 (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id) as team_value
            from public.squads s join public.users_profiles u on u.id = s.user_id where s.league_id = p_league) t);
end $$;

revoke execute on function
  public._scoring(uuid), public._ev(uuid, integer, text, text, integer, integer, text), public._cname(integer), public._pick(uuid, text, text[], integer),
  public._sim_lineup(uuid, text, text, text), public._sim_match(uuid, uuid, text, text), public._score_matchday(uuid), public._play_matchday(uuid),
  public._sim_tick(uuid), public.league_start_season(uuid), public.league_play_matchday_now(uuid), public.league_matchdays(uuid),
  public.matchday_detail(uuid, integer), public.match_detail(uuid), public.league_standings(uuid)
from public, anon, authenticated;
grant execute on function
  public.league_start_season(uuid), public.league_play_matchday_now(uuid), public.league_matchdays(uuid),
  public.matchday_detail(uuid, integer), public.match_detail(uuid), public.league_standings(uuid)
to authenticated;
revoke execute on function public.league_tick_all() from public, anon, authenticated;
grant execute on function public.league_tick_all() to service_role;
