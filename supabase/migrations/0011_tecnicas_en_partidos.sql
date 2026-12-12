-- Fase 7 (ampliación): las técnicas equipadas influyen en los partidos.
-- Un jugador que pertenece a un equipo de la liga usa las técnicas que su dueño le haya enseñado:
-- tiro (más probabilidad de gol), regate, bloqueo y parada (más probabilidad de superar o frenar al rival).

alter table public.match_players add column techs jsonb not null default '[]'::jsonb;
alter table public.match_events add column technique text;

drop function public._ev(uuid, integer, text, text, integer, integer, text);
create function public._ev(p_match uuid, p_minute integer, p_type text, p_side text, p_card integer, p_card2 integer, p_text text, p_tech text default null) returns void
language sql security definer set search_path = '' as $$
  insert into public.match_events (match_id, seq, minute, type, side, card_id, card2_id, text, technique)
  select p_match, coalesce(max(seq), 0) + 1, p_minute, p_type, p_side, p_card, p_card2, p_text, p_tech from public.match_events where match_id = p_match;
$$;

-- Mejor técnica de un tipo (shoot, dribble, block, catch) que tiene el jugador en ese partido, o nulo.
create function public._tech(p_match uuid, p_card integer, p_type text) returns jsonb
language sql stable security definer set search_path = '' as $$
  select e from public.match_players mp, jsonb_array_elements(mp.techs) e
   where mp.match_id = p_match and mp.card_id = p_card and e->>'type' = p_type
   order by (e->>'power')::integer desc limit 1;
$$;

create or replace function public._sim_lineup(p_match uuid, p_side text, p_team text, p_form text) returns void
language plpgsql security definer set search_path = '' as $$
declare f record; v_pos text; v_need integer; v_league uuid;
begin
  select league_id into v_league from public.matches where id = p_match;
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
  update public.match_players mp set techs = coalesce((
      select jsonb_agg(jsonb_build_object('name', t.name, 'type', t.type, 'power', t.power))
        from public.squad_cards sc join public.squad_card_techniques sct on sct.squad_card_id = sc.id join public.techniques t on t.id = sct.technique_id
       where sc.league_id = v_league and sc.card_id = mp.card_id), '[]'::jsonb)
   where mp.match_id = p_match and mp.side = p_side;
end $$;

create or replace function public._sim_match(p_league uuid, p_md uuid, p_home text, p_away text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  m uuid := gen_random_uuid(); fh text; fa text; hname text; aname text;
  gh integer := 0; ga integer := 0; ph integer; mn integer; ht boolean := false;
  atk_h numeric; atk_a numeric; def_h numeric; def_a numeric; mid_h numeric; mid_a numeric;
  att text; dfn text; r_att numeric; r_dfn numeric; p numeric; a1 integer; a2 integer; d1 integer; shooter integer; assist integer; gk integer; v_t jsonb; v_k jsonb;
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
  return m;
end $$;

create or replace function public.match_detail(p_match uuid) returns jsonb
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
                 'card_id', e.card_id, 'card2_id', e.card2_id, 'text', e.text, 'technique', e.technique) order by e.seq), '[]'::jsonb) from public.match_events e where e.match_id = ma.id),
    'players', (select coalesce(jsonb_agg(jsonb_build_object('card_id', p.card_id, 'name', c.name, 'image_url', c.image_url, 'side', p.side,
                 'position', p.position, 'goals', p.goals, 'assists', p.assists, 'saves', p.saves, 'shots', p.shots, 'recoveries', p.recoveries,
                 'key_passes', p.key_passes, 'fouls', p.fouls, 'yellow', p.yellow, 'red', p.red, 'conceded', p.conceded)
                 order by p.side desc, array_position(array['POR', 'DEF', 'MED', 'DEL'], p.position)), '[]'::jsonb)
                from public.match_players p join public.cards c on c.id = p.card_id where p.match_id = ma.id))
    from public.matches ma where ma.id = p_match);
end $$;

revoke execute on function public._ev(uuid, integer, text, text, integer, integer, text, text), public._tech(uuid, integer, text) from public, anon, authenticated;
