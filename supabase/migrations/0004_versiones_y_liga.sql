-- Fase 3 (revisión): cada versión de un personaje (por equipo) es una carta distinta; limpieza de vínculos antiguos
-- en recompute_catalog; y pantalla de liga (league_detail).

create or replace function public.recompute_catalog() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_total numeric;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  select sum(weight) into v_total from public.rarities;
  if coalesce(v_total, 0) <= 0 then raise exception 'pesos_invalidos'; end if;

  -- Cada carta pertenece solo al equipo de su versión (team_main). Se limpian vínculos de importaciones antiguas,
  -- cuando una carta figuraba en varios equipos a la vez.
  delete from public.official_team_cards m
   using public.cards c, public.official_teams t
   where c.id = m.card_id and t.id = m.team_id and t.id <> 'restos'
     and c.source = 'import' and c.team_main is distinct from t.name;

  -- Equipos: cuántos personajes y porteros tienen, y si pueden jugar partidos.
  update public.official_teams t
     set member_count = s.members, character_count = s.chars, goalkeeper_count = s.gks,
         is_ready = (s.chars >= 11 and s.gks >= 1)
    from (select t2.id,
                 count(c.id) as members,
                 count(distinct c.character_id) as chars,
                 count(distinct c.character_id) filter (where c.position = 'POR') as gks
            from public.official_teams t2
            left join public.official_team_cards m on m.team_id = t2.id
            left join public.cards c on c.id = m.card_id and c.is_playable and c.is_active
           group by t2.id) s
   where s.id = t.id and t.id <> 'restos';

  -- Restos: equipo del sistema con las cartas jugables que no están en ningún equipo que pueda jugar
  -- (sin equipo real, o de equipos incompletos). Se rehace en cada recálculo.
  insert into public.official_teams (id, name, is_ready, is_active)
  values ('restos', 'Restos', false, true) on conflict (id) do nothing;
  delete from public.official_team_cards where team_id = 'restos';
  insert into public.official_team_cards (team_id, card_id)
  select 'restos', c.id from public.cards c
   where c.is_playable and c.is_active
     and not exists (select 1 from public.official_team_cards m
                       join public.official_teams t on t.id = m.team_id
                      where m.card_id = c.id and t.is_ready and t.is_active and t.id <> 'restos');
  update public.official_teams t
     set member_count = s.members, character_count = s.chars, goalkeeper_count = s.gks,
         is_ready = (s.chars >= 11 and s.gks >= 1)
    from (select count(c.id) as members, count(distinct c.character_id) as chars,
                 count(distinct c.character_id) filter (where c.position = 'POR') as gks
            from public.official_team_cards m join public.cards c on c.id = m.card_id
           where m.team_id = 'restos') s
   where t.id = 'restos';

  update public.cards c
     set in_ready_team = c.is_playable and c.is_active and exists (
           select 1 from public.official_team_cards m
             join public.official_teams t on t.id = m.team_id and t.is_ready and t.is_active
            where m.card_id = c.id)
   where true;  -- Supabase rechaza UPDATE sin WHERE

  -- Rarezas: se ordenan las cartas por puntuación y se reparten según los pesos configurados.
  with eligible as (
    select id, row_number() over (order by score, md5(id::text)) as rn, count(*) over () as n
      from public.cards where is_playable and not rarity_locked),
  thr as (
    select id as rid, sort_order, sum(weight) over (order by sort_order) / v_total as c
      from public.rarities),
  pick as (
    select e.id, (select t.rid from thr t where t.c >= (e.rn - 0.5) / e.n - 1e-9 order by t.sort_order limit 1) as rid
      from eligible e)
  update public.cards c set rarity_id = p.rid from pick p where p.id = c.id;

  update public.cards set rarity_id = null where not is_playable and not rarity_locked;

  -- Valores: dentro de cada rareza, las mejores cartas cuestan más.
  with r as (
    select c.id, c.rarity_id,
           (row_number() over (partition by c.rarity_id order by c.score, md5(c.id::text)) - 0.5)
             / count(*) over (partition by c.rarity_id) as f
      from public.cards c
     where c.is_playable and c.rarity_id is not null and not c.value_locked)
  update public.cards c
     set value = (round((ra.price_min + (ra.price_max - ra.price_min) * r.f) / 10000) * 10000)::bigint
    from r join public.rarities ra on ra.id = r.rarity_id
   where r.id = c.id;

  update public.cards set value = 0 where not is_playable and not value_locked;

  -- Precio de técnicas: 4.000 por punto de potencia, redondeado al millar.
  update public.techniques set price = (round(power * 4000 / 1000.0) * 1000)::bigint where not price_locked;

  return jsonb_build_object(
    'cards',            (select count(*) from public.cards),
    'playable',         (select count(*) from public.cards where is_playable),
    'in_ready_teams',   (select count(*) from public.cards where in_ready_team),
    'teams',            (select count(*) from public.official_teams),
    'teams_ready',      (select count(*) from public.official_teams where is_ready),
    'techniques',       (select count(*) from public.techniques),
    'learnable',        (select count(*) from public.techniques where is_learnable),
    'by_rarity',        (select coalesce(jsonb_object_agg(r.id, n), '{}'::jsonb)
                           from (select ra.id, count(c.id) as n from public.rarities ra
                                   left join public.cards c on c.rarity_id = ra.id group by ra.id) r));
end $$;

revoke execute on function public.recompute_catalog() from public, anon, authenticated;
grant execute on function public.recompute_catalog() to service_role;

-- Datos de una liga para su pestaña: ajustes, participantes y cuántas cartas siguen libres en la liga.
-- Las cartas son únicas por liga: si alguien vende una (o se borra su cuenta), vuelve al fondo libre de esa liga.
create function public.league_detail(p_league uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  if not public.is_admin() and not exists (select 1 from public.squads where league_id = p_league and user_id = v_uid)
     and not exists (select 1 from public.leagues where id = p_league and status = 'open') then
    raise exception 'no_es_tuyo'; end if;
  return (select jsonb_build_object(
    'league', jsonb_build_object('id', l.id, 'name', l.name, 'status', l.status,
                                 'initial_budget', (l.settings->>'initial_budget')::bigint,
                                 'roster_size', (l.settings->>'roster_size')::integer),
    'my_squad', (select s.id from public.squads s where s.league_id = l.id and s.user_id = v_uid),
    'members', (select coalesce(jsonb_agg(jsonb_build_object(
                  'squad_name', s.name, 'player', u.display_name, 'is_me', s.user_id = v_uid,
                  'cards', (select count(*) from public.squad_cards sc where sc.squad_id = s.id),
                  'team_value', (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id)
                ) order by s.created_at), '[]'::jsonb)
                  from public.squads s join public.users_profiles u on u.id = s.user_id where s.league_id = l.id),
    'cards_owned', (select count(*) from public.squad_cards where league_id = l.id),
    'cards_free',  (select count(*) from public.cards c where c.is_playable and c.is_active and c.in_ready_team
                       and not exists (select 1 from public.squad_cards o where o.league_id = l.id and o.card_id = c.id)))
    from public.leagues l where l.id = p_league);
end $$;

revoke execute on function public.league_detail(uuid) from public, anon, authenticated;
grant execute on function public.league_detail(uuid) to authenticated;

-- La ficha del equipo muestra de qué equipo es cada versión.
create or replace function public.squad_detail(p_squad uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_res jsonb;
begin
  perform public._squad_access(p_squad, false);
  select jsonb_build_object(
    'squad', jsonb_build_object('id', s.id, 'name', s.name, 'league_id', s.league_id, 'league_name', l.name,
                                'budget', s.budget, 'formation', s.formation),
    'formations', (select jsonb_agg(jsonb_build_object('code', f.code, 'defenders', f.defenders,
                      'midfielders', f.midfielders, 'forwards', f.forwards) order by f.sort_order) from public.formations f),
    'slots', (select jsonb_agg(jsonb_build_object('slot', g, 'position', public.slot_position(s.formation, g)) order by g)
                from generate_series(1, 11) g),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object(
        'id', sc.id, 'card_id', c.id, 'name', c.name, 'nickname', c.nickname, 'image_url', c.image_url,
        'position', c.position, 'element', c.element, 'game_code', c.game_code, 'team_main', c.team_main,
        'rarity_id', r.id, 'rarity_name', r.name, 'rarity_color', r.color, 'multiplier', r.stat_multiplier,
        'value', c.value, 'level', sc.level, 'xp', sc.xp,
        'rating', public.card_rating(c.id, sc.level),
        'stats', jsonb_build_object('power', st.power, 'control', st.control, 'technique', st.technique,
                   'pressure', st.pressure, 'physical', st.physical, 'agility', st.agility,
                   'intelligence', st.intelligence, 'total', st.total),
        'lineup_slot', lu.slot,
        'techniques', (select coalesce(jsonb_agg(jsonb_build_object('slot', ct.slot, 'id', t.id, 'name', t.name,
                           'type', t.type, 'element', t.element, 'power', t.power) order by ct.slot), '[]'::jsonb)
                         from public.squad_card_techniques ct join public.techniques t on t.id = ct.technique_id
                        where ct.squad_card_id = sc.id),
        'learnable_ids', (select coalesce(jsonb_agg(ls.technique_id), '[]'::jsonb)
                            from public.card_learnsets ls join public.techniques t2 on t2.id = ls.technique_id and t2.is_learnable
                           where ls.card_id = c.id),
        'stats_played', jsonb_build_object('matches', sc.matches_played, 'goals', sc.goals, 'assists', sc.assists,
                           'saves', sc.saves, 'fantasy_points', sc.fantasy_points)
      ) order by (lu.slot is null), lu.slot, c.value desc), '[]'::jsonb)
        from public.squad_cards sc
        join public.cards c on c.id = sc.card_id
        join public.card_statistics st on st.card_id = c.id
        join public.rarities r on r.id = c.rarity_id
        left join public.squad_lineup lu on lu.squad_card_id = sc.id
       where sc.squad_id = s.id),
    'stock', (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'type', t.type,
                      'element', t.element, 'power', t.power, 'quantity', k.quantity) order by t.name), '[]'::jsonb)
                from public.squad_technique_stock k join public.techniques t on t.id = k.technique_id
               where k.squad_id = s.id),
    'valuation', jsonb_build_object(
        'cards_value', (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id),
        'budget', s.budget,
        'total', s.budget + (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id))
  ) into v_res
  from public.squads s join public.leagues l on l.id = s.league_id where s.id = p_squad;
  return v_res;
end $$;


-- Mínimos por posición suficientes para cualquier formación (5 defensas, 5 medios, 4 delanteros como máximo).
alter table public.leagues alter column settings set default jsonb_build_object(
  'initial_budget', 20000000, 'roster_size', 18,
  'min_per_position', jsonb_build_object('POR', 2, 'DEF', 5, 'MED', 5, 'DEL', 4));
update public.leagues
   set settings = settings || jsonb_build_object('min_per_position', jsonb_build_object('POR', 2, 'DEF', 5, 'MED', 5, 'DEL', 4))
 where settings->'min_per_position' = jsonb_build_object('POR', 2, 'DEF', 4, 'MED', 4, 'DEL', 3);
