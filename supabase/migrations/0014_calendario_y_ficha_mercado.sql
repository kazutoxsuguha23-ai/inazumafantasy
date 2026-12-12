-- Fase 9b: calendario de la liga y ficha de carta del mercado.

-- Calendario: todas las jornadas con su ventana de tiempo y los partidos con su hora.
create function public.league_calendar(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_hours numeric;
begin
  if not public.is_league_member(p_league) and not public.is_admin() then raise exception 'no_eres_miembro'; end if;
  perform public._sim_tick(p_league);
  v_hours := coalesce((public._league_cfg(p_league)->>'matchday_hours')::numeric, 24);
  return jsonb_build_object(
    'hours', v_hours,
    'matchdays', (select coalesce(jsonb_agg(jsonb_build_object(
        'number', d.number, 'status', d.status,
        'starts_at', least(d.scheduled_at, coalesce((select min(m.scheduled_at) from public.matches m where m.matchday_id = d.id), d.scheduled_at)),
        'ends_at', greatest(d.scheduled_at + v_hours * interval '1 hour', coalesce((select max(m.scheduled_at) from public.matches m where m.matchday_id = d.id), d.scheduled_at)),
        'matches', (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'home', m.home_name, 'away', m.away_name, 'at', m.scheduled_at,
                      'status', m.status, 'home_goals', m.home_goals, 'away_goals', m.away_goals) order by m.scheduled_at), '[]'::jsonb)
                    from public.matches m where m.matchday_id = d.id)) order by d.number), '[]'::jsonb)
      from public.matchdays d where d.league_id = p_league));
end $$;

-- Ficha de una carta dentro de una liga: su estado guardado (nivel, técnicas) si ya fue de alguien.
create function public.league_card_info(p_league uuid, p_card integer) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare s record;
begin
  if not public.is_league_member(p_league) and not public.is_admin() then raise exception 'no_eres_miembro'; end if;
  select * into s from public.league_card_state where league_id = p_league and card_id = p_card;
  if not found then return jsonb_build_object('saved', false); end if;
  return jsonb_build_object('saved', true, 'level', s.level, 'xp', s.xp, 'matches_played', s.matches_played, 'goals', s.goals,
    'assists', s.assists, 'saves', s.saves, 'fantasy_points', s.fantasy_points,
    'techniques', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'type', t.type, 'power', t.power) order by (e->>'slot')::int), '[]'::jsonb)
                     from jsonb_array_elements(s.techniques) e join public.techniques t on t.id = e->>'technique_id'));
end $$;

revoke execute on function public.league_calendar(uuid), public.league_card_info(uuid, integer) from public, anon;
grant execute on function public.league_calendar(uuid), public.league_card_info(uuid, integer) to authenticated;
