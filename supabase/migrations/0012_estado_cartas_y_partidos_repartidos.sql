-- Ajustes: estado de las cartas por liga, técnicas aleatorias de los rivales, partidos repartidos durante la jornada
-- y control de la simulación solo para el administrador.

-- ===== 1. Cada carta conserva su estado (nivel, técnicas, estadísticas) en la liga aunque cambie de dueño =====
create table public.league_card_state (
  league_id uuid not null references public.leagues (id) on delete cascade,
  card_id   integer not null references public.cards (id) on delete cascade,
  level smallint not null, xp integer not null,
  matches_played integer not null default 0, goals integer not null default 0, assists integer not null default 0, saves integer not null default 0,
  fantasy_points integer not null default 0,
  techniques jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (league_id, card_id)
);
alter table public.league_card_state enable row level security;   -- sin políticas: solo lo usa el servidor

create function public._save_card_state() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.leagues where id = old.league_id) or not exists (select 1 from public.cards where id = old.card_id) then return old; end if;
  insert into public.league_card_state (league_id, card_id, level, xp, matches_played, goals, assists, saves, fantasy_points, techniques)
  values (old.league_id, old.card_id, old.level, old.xp, old.matches_played, old.goals, old.assists, old.saves, old.fantasy_points,
          coalesce((select jsonb_agg(jsonb_build_object('slot', slot, 'technique_id', technique_id) order by slot) from public.squad_card_techniques where squad_card_id = old.id), '[]'::jsonb))
  on conflict (league_id, card_id) do update set level = excluded.level, xp = excluded.xp, matches_played = excluded.matches_played, goals = excluded.goals,
    assists = excluded.assists, saves = excluded.saves, fantasy_points = excluded.fantasy_points, techniques = excluded.techniques, updated_at = now();
  return old;
end $$;
create trigger squad_cards_save_state before delete on public.squad_cards for each row execute function public._save_card_state();

create function public._restore_card_state() returns trigger
language plpgsql security definer set search_path = '' as $$
declare s record;
begin
  select * into s from public.league_card_state where league_id = new.league_id and card_id = new.card_id;
  if not found then return new; end if;
  perform set_config('app.restoring', 'on', true);
  update public.squad_cards set level = s.level, xp = s.xp, matches_played = s.matches_played, goals = s.goals, assists = s.assists,
         saves = s.saves, fantasy_points = s.fantasy_points where id = new.id;
  insert into public.squad_card_techniques (squad_card_id, slot, technique_id)
  select new.id, (e->>'slot')::smallint, e->>'technique_id' from jsonb_array_elements(s.techniques) e join public.techniques t on t.id = e->>'technique_id';
  perform set_config('app.restoring', 'off', true);
  return new;
end $$;
create trigger squad_cards_restore_state after insert on public.squad_cards for each row execute function public._restore_card_state();

-- Si la carta ya vuelve con sus técnicas guardadas, no se le añaden técnicas aleatorias nuevas al adquirirla.
create function public._guard_random_techniques() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('app.restoring', true) = 'on' then return new; end if;
  if exists (select 1 from public.squad_cards sc join public.league_card_state s on s.league_id = sc.league_id and s.card_id = sc.card_id
              where sc.id = new.squad_card_id and sc.acquired_at = now()) then return null; end if;
  return new;
end $$;
create trigger squad_card_techniques_guard before insert on public.squad_card_techniques for each row execute function public._guard_random_techniques();

create function public._card_level(p_league uuid, p_card integer) returns integer
language sql stable security definer set search_path = '' as $$
  select coalesce((select level from public.squad_cards where league_id = p_league and card_id = p_card),
                  (select level from public.league_card_state where league_id = p_league and card_id = p_card), 1)::integer;
$$;

-- ===== 2. Partidos repartidos durante la jornada =====
alter table public.matchdays drop constraint matchdays_status_check;
alter table public.matchdays add constraint matchdays_status_check check (status in ('scheduled', 'running', 'played'));
alter table public.matches add column status text not null default 'played' check (status in ('scheduled', 'played'));
alter table public.matches add column scheduled_at timestamptz;
update public.matches set scheduled_at = created_at where scheduled_at is null;
alter table public.matches alter column status set default 'scheduled';
create index matches_due_idx on public.matches (league_id, status, scheduled_at);

drop function public._play_matchday(uuid);
drop function public._score_matchday(uuid);
drop function public._sim_match(uuid, uuid, text, text);
drop function public.league_play_matchday_now(uuid);

create or replace function public._sim_lineup(p_match uuid, p_side text, p_team text, p_form text) returns void
language plpgsql security definer set search_path = '' as $$
declare f record; v_pos text; v_need integer; v_league uuid;
begin
  select league_id into v_league from public.matches where id = p_match;
  select * into f from public.formations where code = p_form;
  for v_pos, v_need in select * from (values ('POR', 1), ('DEF', f.defenders::integer), ('MED', f.midfielders::integer), ('DEL', f.forwards::integer)) v(p, n) loop
    insert into public.match_players (match_id, card_id, side, position, rating)
    select p_match, q.id, p_side, q.position, coalesce(public.card_rating(q.id, public._card_level(v_league, q.id)), 1)
      from (select distinct on (c.character_id) c.id, c.position, c.character_id
              from public.official_team_cards t join public.cards c on c.id = t.card_id
             where t.team_id = p_team and c.is_playable and c.is_active and c.position = v_pos
               and not exists (select 1 from public.match_players mp join public.cards c2 on c2.id = mp.card_id
                                where mp.match_id = p_match and c2.character_id = c.character_id)
             order by c.character_id, random()) q
     order by random() limit v_need;
  end loop;
  insert into public.match_players (match_id, card_id, side, position, rating)
  select p_match, q.id, p_side, q.position, coalesce(public.card_rating(q.id, public._card_level(v_league, q.id)), 1)
    from (select distinct on (c.character_id) c.id, c.position, c.character_id
            from public.official_team_cards t join public.cards c on c.id = t.card_id
           where t.team_id = p_team and c.is_playable and c.is_active and c.position <> 'POR'
             and not exists (select 1 from public.match_players mp where mp.match_id = p_match and mp.card_id = c.id)
             and not exists (select 1 from public.match_players mp join public.cards c2 on c2.id = mp.card_id
                              where mp.match_id = p_match and c2.character_id = c.character_id)
           order by c.character_id, random()) q
   order by random() limit greatest(0, 11 - (select count(*) from public.match_players where match_id = p_match and side = p_side))::integer;
  update public.match_players mp set techs = coalesce(case
      when exists (select 1 from public.squad_cards sc where sc.league_id = v_league and sc.card_id = mp.card_id) then
        (select jsonb_agg(jsonb_build_object('name', t.name, 'type', t.type, 'power', t.power))
           from public.squad_cards sc join public.squad_card_techniques s on s.squad_card_id = sc.id join public.techniques t on t.id = s.technique_id
          where sc.league_id = v_league and sc.card_id = mp.card_id)
      when exists (select 1 from public.league_card_state st where st.league_id = v_league and st.card_id = mp.card_id) then
        (select jsonb_agg(jsonb_build_object('name', t.name, 'type', t.type, 'power', t.power))
           from public.league_card_state st cross join lateral jsonb_array_elements(st.techniques) e join public.techniques t on t.id = e->>'technique_id'
          where st.league_id = v_league and st.card_id = mp.card_id)
      else
        (select jsonb_agg(jsonb_build_object('name', r.name, 'type', r.type, 'power', r.power))
           from (select t.name, t.type, t.power from public.card_learnsets l join public.techniques t on t.id = l.technique_id and t.is_learnable and t.is_active
                  where l.card_id = mp.card_id order by random() limit (1 + floor(random() * 4))::integer) r)
    end, '[]'::jsonb)
   where mp.match_id = p_match and mp.side = p_side;
end $$;

create function public._score_match(p_match uuid) returns void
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
         saves = sc.saves + mp.saves, fantasy_points = sc.fantasy_points + round(fp.points)::integer
    from public.fantasy_points fp join public.match_players mp on mp.match_id = fp.match_id and mp.card_id = fp.card_id
   where fp.match_id = p_match and sc.squad_id = fp.squad_id and sc.card_id = fp.card_id;
end $$;

create function public._play_match(p_match uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  m uuid := p_match; mt record; fh text; fa text; hname text; aname text; p_home text; p_away text;
  gh integer := 0; ga integer := 0; ph integer; mn integer; ht boolean := false;
  atk_h numeric; atk_a numeric; def_h numeric; def_a numeric; mid_h numeric; mid_a numeric;
  att text; dfn text; r_att numeric; r_dfn numeric; p numeric; a1 integer; a2 integer; d1 integer; shooter integer; assist integer; gk integer; v_t jsonb; v_k jsonb;
begin
  select * into mt from public.matches where id = m for update;
  if mt.id is null or mt.status <> 'scheduled' then return; end if;
  p_home := mt.home_team; p_away := mt.away_team; hname := mt.home_name; aname := mt.away_name; fh := mt.home_formation; fa := mt.away_formation;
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
      v_t := public._tech(m, a2, 'dribble'); v_k := public._tech(m, d1, 'block');
      if random() < 0.5 + 1.5 * (r_att - r_dfn) / (r_att + r_dfn) + least(0.2, coalesce((v_t->>'power')::numeric, 0) / 800) - least(0.2, coalesce((v_k->>'power')::numeric, 0) / 800) then
        perform public._ev(m, mn, 'dribble', att, a2, d1, public._cname(a2) || ' regatea a ' || public._cname(d1) ||
          case when v_t is not null then ' con ' || (v_t->>'name') else '' end || '.', v_t->>'name');
      else
        update public.match_players set recoveries = recoveries + 1 where match_id = m and card_id = d1;
        perform public._ev(m, mn, 'recovery', dfn, d1, a2, public._cname(d1) || ' recupera el balón ante ' || public._cname(a2) ||
          case when v_k is not null then ' con ' || (v_k->>'name') else '' end || '.', v_k->>'name');
        continue;
      end if;
    end if;
    p := least(0.7, greatest(0.1, 0.35 + 2.0 * (r_att - r_dfn) / (r_att + r_dfn)));
    continue when random() > p;

    shooter := public._pick(m, att, array['DEL', 'MED']);
    assist := case when random() < 0.6 then public._pick(m, att, array['MED', 'DEL'], shooter) end;
    gk := coalesce(public._pick(m, dfn, array['POR']), d1);
    v_t := case when random() < 0.7 then public._tech(m, shooter, 'shoot') end; v_k := public._tech(m, gk, 'catch');
    update public.match_players set shots = shots + 1 where match_id = m and card_id = shooter;
    perform public._ev(m, mn, 'shot', att, shooter, assist, public._cname(shooter) || ' dispara a puerta' ||
      case when v_t is not null then ' con ' || (v_t->>'name') else '' end ||
      case when assist is not null then ', tras pase de ' || public._cname(assist) else '' end || '.', v_t->>'name');
    if random() < least(0.8, greatest(0.08, 0.30 + 1.5 * (r_att - r_dfn) / (r_att + r_dfn)
         + least(0.22, coalesce((v_t->>'power')::numeric, 0) / 600) - least(0.12, coalesce((v_k->>'power')::numeric, 0) / 1200))) then
      if att = 'home' then gh := gh + 1; else ga := ga + 1; end if;
      update public.match_players set goals = goals + 1 where match_id = m and card_id = shooter;
      if assist is not null then update public.match_players set assists = assists + 1 where match_id = m and card_id = assist; end if;
      perform public._ev(m, mn, 'goal', att, shooter, assist, '¡GOL de ' || public._cname(shooter) ||
        case when v_t is not null then ' con ' || (v_t->>'name') else '' end || '! ' || gh || '-' || ga || '.', v_t->>'name');
    else
      if assist is not null then update public.match_players set key_passes = key_passes + 1 where match_id = m and card_id = assist; end if;
      if random() < 0.55 + least(0.2, coalesce((v_k->>'power')::numeric, 0) / 1000) then
        update public.match_players set saves = saves + 1 where match_id = m and card_id = gk;
        perform public._ev(m, mn, 'save', dfn, gk, shooter, public._cname(gk) || ' detiene el disparo de ' || public._cname(shooter) ||
          case when v_k is not null then ' con ' || (v_k->>'name') else '' end || '.', v_k->>'name');
      else
        perform public._ev(m, mn, 'miss', att, shooter, null, 'El disparo de ' || public._cname(shooter) || ' se va fuera.');
      end if;
    end if;
  end loop;
  perform public._ev(m, 90, 'fulltime', null, null, null, 'Final del partido: ' || hname || ' ' || gh || '-' || ga || ' ' || aname || '.');
  update public.matches set home_goals = gh, away_goals = ga where id = m;
  update public.match_players set conceded = case side when 'home' then ga else gh end where match_id = m;
  update public.matches set status = 'played' where id = m;
  perform public._score_match(m);
  perform public._finish_if_done(mt.matchday_id);
end $$;

create function public._create_match(p_league uuid, p_md uuid, p_home text, p_away text, p_at timestamptz) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid; fh text; fa text; hname text; aname text;
begin
  select name into hname from public.official_teams where id = p_home;
  select name into aname from public.official_teams where id = p_away;
  select code into fh from public.formations order by random() limit 1;
  select code into fa from public.formations order by random() limit 1;
  insert into public.matches (league_id, matchday_id, home_team, away_team, home_name, away_name, home_formation, away_formation, status, scheduled_at)
  values (p_league, p_md, p_home, p_away, hname, aname, fh, fa, 'scheduled', p_at) returning id into v_id;
  return v_id;
end $$;

-- Abre una jornada: decide los emparejamientos y reparte los partidos a lo largo de la jornada (los once de cada equipo se sortean al jugarse).
create function public._open_matchday(p_md uuid, p_start timestamptz) returns integer
language plpgsql security definer set search_path = '' as $$
declare md record; v_teams text[]; i integer; v_extra text; v_win numeric;
begin
  select * into md from public.matchdays where id = p_md for update;
  if md.id is null or md.status <> 'scheduled' then return 0; end if;
  v_win := (public._league_cfg(md.league_id)->>'matchday_hours')::numeric * 3600 * 0.9;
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
    perform public._create_match(md.league_id, md.id, v_teams[2 * i - 1], v_teams[2 * i], p_start + make_interval(secs => v_win * random()));
  end loop;
  update public.matchdays set status = 'running' where id = p_md;
  return cardinality(v_teams) / 2;
end $$;

create function public._finish_if_done(p_md uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare md record; r record; v_lname text; v_top record;
begin
  select * into md from public.matchdays where id = p_md for update;
  if md.id is null or md.status = 'played' then return; end if;
  if exists (select 1 from public.matches where matchday_id = p_md and status = 'scheduled') or not exists (select 1 from public.matches where matchday_id = p_md) then return; end if;
  update public.matchdays set status = 'played', played_at = now() where id = p_md;
  select name into v_lname from public.leagues where id = md.league_id;
  for r in select s2.user_id, coalesce((select sum(points) from public.fantasy_points where matchday_id = p_md and squad_id = s2.id), 0) as pts
             from public.squads s2 where s2.league_id = md.league_id loop
    perform public._notify(r.user_id, md.league_id, 'matchday', v_lname || ': jornada ' || md.number || ' jugada',
      'Tu equipo ha sumado ' || round(r.pts, 1) || ' puntos.', '/liga/' || md.league_id || '/partidos');
  end loop;
  if not exists (select 1 from public.matchdays where league_id = md.league_id and status <> 'played') then
    update public.leagues set season_status = 'finished' where id = md.league_id;
    select s.name, coalesce(sum(f.points), 0) as pts into v_top from public.squads s left join public.fantasy_points f on f.squad_id = s.id
     where s.league_id = md.league_id group by s.id, s.name order by coalesce(sum(f.points), 0) desc, s.name limit 1;
    perform public._notify_league(md.league_id, null, 'season_finished', v_lname || ': temporada terminada',
      'Campeón: ' || v_top.name || ' con ' || round(v_top.pts, 1) || ' puntos.', '/liga/' || md.league_id || '/clasificacion');
  end if;
end $$;

create or replace function public._sim_tick(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare r record;
begin
  if not exists (select 1 from public.leagues where id = p_league and season_status = 'running') then return; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  for r in select id, scheduled_at from public.matchdays where league_id = p_league and status = 'scheduled' and scheduled_at <= now() order by number loop
    perform public._open_matchday(r.id, r.scheduled_at);
  end loop;
  for r in select id from public.matches where league_id = p_league and status = 'scheduled' and scheduled_at <= now() order by scheduled_at loop
    perform public._play_match(r.id);
  end loop;
end $$;

-- ===== 3. Control de la simulación: solo el administrador =====
create function public.admin_start_matchday(p_league uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare md record;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  if not exists (select 1 from public.leagues where id = p_league and season_status = 'running') then raise exception 'sin_jornadas'; end if;
  if exists (select 1 from public.matchdays where league_id = p_league and status = 'running') then raise exception 'jornada_en_curso'; end if;
  select * into md from public.matchdays where league_id = p_league and status = 'scheduled' order by number limit 1;
  if md.id is null then raise exception 'sin_jornadas'; end if;
  update public.matchdays set scheduled_at = now() where id = md.id;
  perform public._open_matchday(md.id, now());
  insert into public.admin_audit_logs (admin_id, action, target_id, details) values ((select auth.uid()), 'matchday_start', null, jsonb_build_object('liga', p_league, 'jornada', md.number));
  return md.number;
end $$;

create function public.admin_play_match(p_match uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_status text;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  select league_id, status into v_league, v_status from public.matches where id = p_match;
  if v_league is null then raise exception 'partido_no_existe'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || v_league::text));
  if v_status <> 'scheduled' then return jsonb_build_object('ended', true); end if;
  perform public._play_match(p_match);
  insert into public.admin_audit_logs (admin_id, action, target_id, details) values ((select auth.uid()), 'match_play', null, jsonb_build_object('liga', v_league, 'partido', p_match));
  return jsonb_build_object('status', 'played');
end $$;

create function public.admin_finish_matchday(p_league uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare r record; n integer := 0;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  perform pg_advisory_xact_lock(hashtext('sim:' || p_league::text));
  for r in select m.id from public.matches m join public.matchdays d on d.id = m.matchday_id
            where m.league_id = p_league and m.status = 'scheduled' and d.status = 'running' order by m.scheduled_at loop
    perform public._play_match(r.id); n := n + 1;
  end loop;
  insert into public.admin_audit_logs (admin_id, action, target_id, details) values ((select auth.uid()), 'matchday_finish', null, jsonb_build_object('liga', p_league, 'partidos', n));
  return n;
end $$;

-- ===== 4. Lectura =====
create or replace function public.league_matchdays(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league);
begin
  perform public._sim_tick(p_league);
  return (select jsonb_build_object(
    'season_status', l.season_status, 'started_at', l.season_started_at,
    'matchdays', (select coalesce(jsonb_agg(jsonb_build_object(
        'number', d.number, 'status', d.status, 'scheduled_at', d.scheduled_at, 'played_at', d.played_at,
        'matches', (select count(*) from public.matches ma where ma.matchday_id = d.id),
        'matches_played', (select count(*) from public.matches ma where ma.matchday_id = d.id and ma.status = 'played'),
        'my_points', (select sum(points) from public.fantasy_points f where f.matchday_id = d.id and f.squad_id = v_me)) order by d.number), '[]'::jsonb)
        from public.matchdays d where d.league_id = p_league))
    from public.leagues l where l.id = p_league);
end $$;

create or replace function public.matchday_detail(p_league uuid, p_number integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league); v_md uuid;
begin
  select id into v_md from public.matchdays where league_id = p_league and number = p_number and status in ('running', 'played');
  if v_md is null then raise exception 'jornada_no_jugada'; end if;
  return jsonb_build_object(
    'number', p_number,
    'matches', (select coalesce(jsonb_agg(jsonb_build_object('id', ma.id, 'home', ma.home_name, 'away', ma.away_name, 'status', ma.status, 'scheduled_at', ma.scheduled_at,
                  'home_goals', case when ma.status = 'played' then ma.home_goals end, 'away_goals', case when ma.status = 'played' then ma.away_goals end)
                  order by ma.scheduled_at), '[]'::jsonb) from public.matches ma where ma.matchday_id = v_md),
    'scores', (select coalesce(jsonb_agg(jsonb_build_object('squad_id', s.id, 'squad_name', s.name, 'is_me', s.id = v_me,
                  'points', coalesce((select sum(points) from public.fantasy_points f where f.matchday_id = v_md and f.squad_id = s.id), 0))
                  order by coalesce((select sum(points) from public.fantasy_points f where f.matchday_id = v_md and f.squad_id = s.id), 0) desc), '[]'::jsonb)
                from public.squads s where s.league_id = p_league),
    'mine', (select coalesce(jsonb_agg(jsonb_build_object('match_id', f.match_id, 'card_id', f.card_id, 'name', c.name, 'image_url', c.image_url,
                  'position', c.position, 'slot_position', f.slot_position, 'points', f.points, 'breakdown', f.breakdown) order by f.points desc), '[]'::jsonb)
               from public.fantasy_points f join public.cards c on c.id = f.card_id where f.matchday_id = v_md and f.squad_id = v_me));
end $$;

create or replace function public.match_detail(p_match uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_league uuid;
begin
  select league_id into v_league from public.matches where id = p_match;
  if v_league is null then raise exception 'partido_no_existe'; end if;
  perform public._my_squad_in(v_league);
  if (select status from public.matches where id = p_match) <> 'played' then raise exception 'partido_no_jugado'; end if;
  return (select jsonb_build_object(
    'id', ma.id, 'home', ma.home_name, 'away', ma.away_name, 'home_goals', ma.home_goals, 'away_goals', ma.away_goals,
    'home_formation', ma.home_formation, 'away_formation', ma.away_formation,
    'events', (select coalesce(jsonb_agg(jsonb_build_object('seq', e.seq, 'minute', e.minute, 'type', e.type, 'side', e.side,
                 'card_id', e.card_id, 'card2_id', e.card2_id, 'text', e.text, 'technique', e.technique) order by e.seq), '[]'::jsonb) from public.match_events e where e.match_id = ma.id),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('card_id', p.card_id, 'name', c.name, 'image_url', c.image_url, 'side', p.side,
                 'position', p.position, 'goals', p.goals, 'assists', p.assists, 'saves', p.saves, 'shots', p.shots, 'recoveries', p.recoveries,
                 'key_passes', p.key_passes, 'fouls', p.fouls, 'yellow', p.yellow, 'red', p.red, 'conceded', p.conceded)
                 order by p.side desc, array_position(array['POR', 'DEF', 'MED', 'DEL'], p.position)), '[]'::jsonb)
                from public.match_players p join public.cards c on c.id = p.card_id where p.match_id = ma.id))
    from public.matches ma where ma.id = p_match);
end $$;

revoke execute on function
  public._save_card_state(), public._restore_card_state(), public._guard_random_techniques(), public._card_level(uuid, integer),
  public._sim_lineup(uuid, text, text, text), public._score_match(uuid), public._play_match(uuid), public._create_match(uuid, uuid, text, text, timestamptz),
  public._open_matchday(uuid, timestamptz), public._finish_if_done(uuid), public._sim_tick(uuid),
  public.admin_start_matchday(uuid), public.admin_play_match(uuid), public.admin_finish_matchday(uuid),
  public.league_matchdays(uuid), public.matchday_detail(uuid, integer), public.match_detail(uuid)
from public, anon, authenticated;
grant execute on function
  public.admin_start_matchday(uuid), public.admin_play_match(uuid), public.admin_finish_matchday(uuid),
  public.league_matchdays(uuid), public.matchday_detail(uuid, integer), public.match_detail(uuid)
to authenticated;
