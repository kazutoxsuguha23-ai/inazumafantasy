-- Fase 3: el equipo 'Restos' recoge las cartas sin equipo que pueda jugar partidos, y se crean
-- ligas mínimas, formaciones, equipos de usuario, alineaciones y técnicas por carta.

create or replace function public.recompute_catalog() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_total numeric;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  select sum(weight) into v_total from public.rarities;
  if coalesce(v_total, 0) <= 0 then raise exception 'pesos_invalidos'; end if;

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

-- ===== Fase 3: ligas (mínimo), formaciones, equipos de usuario, alineaciones y técnicas =====

create table public.leagues (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 2 and 40),
  status     text not null default 'open' check (status in ('open', 'closed')),
  settings   jsonb not null default jsonb_build_object(
               'initial_budget', 20000000, 'roster_size', 18,
               'min_per_position', jsonb_build_object('POR', 2, 'DEF', 4, 'MED', 4, 'DEL', 3)),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.formations (
  code        text primary key,
  defenders   smallint not null,
  midfielders smallint not null,
  forwards    smallint not null,
  sort_order  smallint not null,
  check (defenders + midfielders + forwards = 10)
);
insert into public.formations values
  ('4-4-2', 4, 4, 2, 1), ('4-3-3', 4, 3, 3, 2), ('3-5-2', 3, 5, 2, 3), ('4-5-1', 4, 5, 1, 4),
  ('3-4-3', 3, 4, 3, 5), ('5-3-2', 5, 3, 2, 6), ('5-4-1', 5, 4, 1, 7), ('4-2-4', 4, 2, 4, 8);

create table public.squads (
  id         uuid primary key default gen_random_uuid(),
  league_id  uuid not null references public.leagues (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 2 and 30),
  budget     bigint not null default 0 check (budget >= 0),
  formation  text not null default '4-4-2' references public.formations (code),
  created_at timestamptz not null default now(),
  unique (league_id, user_id)
);

-- Una carta concreta que posee un equipo. En una liga, cada carta tiene un solo dueño.
create table public.squad_cards (
  id            uuid primary key default gen_random_uuid(),
  squad_id      uuid not null references public.squads (id) on delete cascade,
  league_id     uuid not null references public.leagues (id) on delete cascade,
  card_id       integer not null references public.cards (id),
  level         smallint not null default 1 check (level between 1 and 99),
  xp            integer not null default 0 check (xp >= 0),
  acquired_for  bigint not null default 0,
  acquired_at   timestamptz not null default now(),
  matches_played integer not null default 0,
  goals          integer not null default 0,
  assists        integer not null default 0,
  saves          integer not null default 0,
  fantasy_points integer not null default 0,
  unique (league_id, card_id)
);
create index squad_cards_squad_idx on public.squad_cards (squad_id);

create table public.squad_lineup (
  squad_id      uuid not null references public.squads (id) on delete cascade,
  slot          smallint not null check (slot between 1 and 11),
  squad_card_id uuid not null unique references public.squad_cards (id) on delete cascade,
  primary key (squad_id, slot)
);

create table public.squad_card_techniques (
  squad_card_id uuid not null references public.squad_cards (id) on delete cascade,
  slot          smallint not null check (slot between 1 and 4),
  technique_id  text not null references public.techniques (id),
  primary key (squad_card_id, slot),
  unique (squad_card_id, technique_id)
);

create table public.squad_technique_stock (
  squad_id     uuid not null references public.squads (id) on delete cascade,
  technique_id text not null references public.techniques (id),
  quantity     integer not null check (quantity >= 0),   -- 0 solo un instante: al gastar la última copia se borra la fila
  primary key (squad_id, technique_id)
);

-- Todo el acceso es por funciones; el navegador no toca estas tablas directamente.
do $$
declare t text;
begin
  foreach t in array array['leagues', 'formations', 'squads', 'squad_cards', 'squad_lineup',
                           'squad_card_techniques', 'squad_technique_stock']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
end $$;

-- ===== Utilidades =====

-- Posición que exige el hueco 1..11 de una formación (1 = portero, luego defensas, medios, delanteros).
create function public.slot_position(p_formation text, p_slot integer) returns text
language sql stable set search_path = '' as $$
  select case when p_slot = 1 then 'POR'
              when p_slot <= 1 + f.defenders then 'DEF'
              when p_slot <= 1 + f.defenders + f.midfielders then 'MED'
              else 'DEL' end
    from public.formations f where f.code = p_formation;
$$;

-- Valoración provisional de una carta: total de estadísticas x multiplicador de rareza x factor de nivel
-- (del 70 % en nivel 1 al 100 % en nivel 99). La Fase 7 puede refinarla.
create function public.card_rating(p_card integer, p_level integer) returns numeric
language sql stable set search_path = '' as $$
  select round(s.total * r.stat_multiplier * (0.7 + 0.3 * (p_level - 1) / 98.0), 1)
    from public.card_statistics s
    join public.cards c on c.id = s.card_id
    join public.rarities r on r.id = c.rarity_id
   where s.card_id = p_card;
$$;

-- Dueño del equipo (o administrador); si no, error.
create function public._squad_access(p_squad uuid, p_owner_only boolean) returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if exists (select 1 from public.squads where id = p_squad and user_id = (select auth.uid()))
     or (not p_owner_only and public.is_admin()) then return; end if;
  raise exception 'no_es_tuyo';
end $$;

-- Mejor once posible según la formación del equipo.
create function public._auto_lineup(p_squad uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.squad_lineup where squad_id = p_squad;
  insert into public.squad_lineup (squad_id, slot, squad_card_id)
  with f as (select s.formation from public.squads s where s.id = p_squad),
  sl as (select g as slot, public.slot_position((select formation from f), g) as pos,
                row_number() over (partition by public.slot_position((select formation from f), g) order by g) as k
           from generate_series(1, 11) g),
  cs as (select sc.id, c.position as pos,
                row_number() over (partition by c.position
                                   order by public.card_rating(sc.card_id, sc.level) desc, sc.id) as k
           from public.squad_cards sc join public.cards c on c.id = sc.card_id
          where sc.squad_id = p_squad)
  select p_squad, sl.slot, cs.id from sl join cs on cs.pos = sl.pos and cs.k = sl.k;
end $$;

-- Reparto inicial al azar: mínimos por posición y el resto libre; 1 a 4 técnicas al azar por carta.
create function public._deal_roster(p_squad uuid, p_league uuid, p_size integer, p_min jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare v_pos text; v_need integer; v_have integer;
begin
  for v_pos, v_need in select key, value::integer from jsonb_each_text(p_min) loop
    insert into public.squad_cards (squad_id, league_id, card_id)
    select p_squad, p_league, c.id from public.cards c
     where c.is_playable and c.is_active and c.in_ready_team and c.position = v_pos
       and not exists (select 1 from public.squad_cards o where o.league_id = p_league and o.card_id = c.id)
     order by random() limit v_need;
  end loop;
  select count(*) into v_have from public.squad_cards where squad_id = p_squad;
  if v_have < p_size then
    insert into public.squad_cards (squad_id, league_id, card_id)
    select p_squad, p_league, c.id from public.cards c
     where c.is_playable and c.is_active and c.in_ready_team
       and not exists (select 1 from public.squad_cards o where o.league_id = p_league and o.card_id = c.id)
     order by random() limit p_size - v_have;
  end if;
  if (select count(*) from public.squad_cards where squad_id = p_squad) < p_size then
    raise exception 'sin_cartas_suficientes';
  end if;

  insert into public.squad_card_techniques (squad_card_id, slot, technique_id)
  with n as materialized (select id, card_id, 1 + floor(random() * 4)::integer as want
                            from public.squad_cards where squad_id = p_squad),
  pick as (select n.id, n.want, l.technique_id,
                  row_number() over (partition by n.id order by random()) as rn
             from n join public.card_learnsets l on l.card_id = n.card_id
             join public.techniques t on t.id = l.technique_id and t.is_learnable and t.is_active)
  select id, rn, technique_id from pick where rn <= want;
end $$;

-- ===== Ligas (la Fase 5 añade invitaciones y ajustes) =====

create function public.admin_create_league(p_name text, p_settings jsonb default '{}'::jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  insert into public.leagues (name, created_by) values (btrim(p_name), (select auth.uid())) returning id into v_id;
  update public.leagues set settings = settings || coalesce(p_settings, '{}'::jsonb) where id = v_id;
  if (select (settings->>'initial_budget')::bigint from public.leagues where id = v_id) < 0
     or (select (settings->>'roster_size')::integer from public.leagues where id = v_id) not between 11 and 40
     or (select coalesce(sum(value::integer), 0) from public.leagues l, jsonb_each_text(l.settings->'min_per_position')
          where l.id = v_id) > (select (settings->>'roster_size')::integer from public.leagues where id = v_id)
  then raise exception 'ajustes_invalidos'; end if;
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'league_create', null, jsonb_build_object('liga', v_id, 'nombre', btrim(p_name)));
  return v_id;
end $$;

create function public.open_leagues() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', l.id, 'name', l.name,
            'initial_budget', (l.settings->>'initial_budget')::bigint,
            'roster_size', (l.settings->>'roster_size')::integer,
            'squads', (select count(*) from public.squads s where s.league_id = l.id),
            'my_squad', (select s.id from public.squads s where s.league_id = l.id and s.user_id = (select auth.uid()))
          ) order by l.created_at), '[]'::jsonb)
            from public.leagues l where l.status = 'open');
end $$;

-- ===== Equipos =====

create function public.create_squad(p_league uuid, p_name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_set jsonb; v_id uuid; v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 then raise exception 'nombre_invalido'; end if;
  select settings into v_set from public.leagues where id = p_league and status = 'open';
  if v_set is null then raise exception 'liga_no_disponible'; end if;
  if exists (select 1 from public.squads where league_id = p_league and user_id = v_uid) then
    raise exception 'ya_tienes_equipo'; end if;
  perform pg_advisory_xact_lock(hashtext(p_league::text));
  insert into public.squads (league_id, user_id, name, budget)
  values (p_league, v_uid, btrim(p_name), (v_set->>'initial_budget')::bigint) returning id into v_id;
  perform public._deal_roster(v_id, p_league, (v_set->>'roster_size')::integer, v_set->'min_per_position');
  perform public._auto_lineup(v_id);
  return v_id;
end $$;

create function public.my_squads() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object(
            'id', s.id, 'name', s.name, 'league_id', s.league_id, 'league_name', l.name,
            'budget', s.budget, 'formation', s.formation,
            'card_count', (select count(*) from public.squad_cards sc where sc.squad_id = s.id),
            'team_value', (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = s.id)
          ) order by s.created_at), '[]'::jsonb)
            from public.squads s join public.leagues l on l.id = s.league_id
           where s.user_id = (select auth.uid()));
end $$;

create function public.squad_detail(p_squad uuid) returns jsonb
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
        'position', c.position, 'element', c.element, 'game_code', c.game_code,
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

create function public.rename_squad(p_squad uuid, p_name text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._squad_access(p_squad, true);
  if char_length(btrim(coalesce(p_name, ''))) not between 2 and 30 then raise exception 'nombre_invalido'; end if;
  update public.squads set name = btrim(p_name) where id = p_squad;
end $$;

create function public.set_formation(p_squad uuid, p_formation text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._squad_access(p_squad, true);
  if not exists (select 1 from public.formations where code = p_formation) then raise exception 'formacion_no_existe'; end if;
  update public.squads set formation = p_formation where id = p_squad;
  -- los jugadores que ya no encajan en su hueco salen del once (quedan en el banquillo)
  delete from public.squad_lineup l
   using public.squad_cards sc, public.cards c
   where l.squad_id = p_squad and sc.id = l.squad_card_id and c.id = sc.card_id
     and c.position <> public.slot_position(p_formation, l.slot);
end $$;

-- p_cards: exactamente 11 entradas en orden de hueco (portero, defensas, medios, delanteros); null = hueco vacío.
create function public.set_lineup(p_squad uuid, p_cards uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_form text; v_i integer; v_pos text;
begin
  perform public._squad_access(p_squad, true);
  if p_cards is null or coalesce(array_length(p_cards, 1), 0) <> 11 then raise exception 'alineacion_invalida'; end if;
  select formation into v_form from public.squads where id = p_squad;
  if (select count(x) from unnest(p_cards) x where x is not null)
     <> (select count(distinct x) from unnest(p_cards) x where x is not null) then
    raise exception 'carta_repetida'; end if;
  for v_i in 1..11 loop
    continue when p_cards[v_i] is null;
    select c.position into v_pos from public.squad_cards sc join public.cards c on c.id = sc.card_id
     where sc.id = p_cards[v_i] and sc.squad_id = p_squad;
    if v_pos is null then raise exception 'carta_no_es_tuya'; end if;
    if v_pos <> public.slot_position(v_form, v_i) then raise exception 'posicion_incorrecta'; end if;
  end loop;
  delete from public.squad_lineup where squad_id = p_squad;
  insert into public.squad_lineup (squad_id, slot, squad_card_id)
  select p_squad, g, p_cards[g] from generate_series(1, 11) g where p_cards[g] is not null;
end $$;

create function public.auto_lineup(p_squad uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._squad_access(p_squad, true);
  perform public._auto_lineup(p_squad);
end $$;

-- ===== Técnicas de cada carta =====

create function public.teach_technique(p_card uuid, p_slot integer, p_technique text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_squad uuid; v_cid integer; v_n integer;
begin
  select sc.squad_id, sc.card_id into v_squad, v_cid from public.squad_cards sc where sc.id = p_card;
  if v_squad is null then raise exception 'no_es_tuyo'; end if;
  perform public._squad_access(v_squad, true);
  if p_slot is null or p_slot not between 1 and 4 then raise exception 'hueco_invalido'; end if;
  if not exists (select 1 from public.card_learnsets l join public.techniques t on t.id = l.technique_id
                  where l.card_id = v_cid and l.technique_id = p_technique and t.is_learnable and t.is_active)
  then raise exception 'tecnica_incompatible'; end if;
  if exists (select 1 from public.squad_card_techniques where squad_card_id = p_card and technique_id = p_technique)
  then raise exception 'ya_la_tiene'; end if;
  update public.squad_technique_stock set quantity = quantity - 1
   where squad_id = v_squad and technique_id = p_technique and quantity > 0;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'sin_stock'; end if;
  delete from public.squad_technique_stock where squad_id = v_squad and technique_id = p_technique and quantity = 0;
  insert into public.squad_card_techniques (squad_card_id, slot, technique_id) values (p_card, p_slot, p_technique)
  on conflict (squad_card_id, slot) do update set technique_id = excluded.technique_id;
end $$;

create function public.forget_technique(p_card uuid, p_slot integer) returns void
language plpgsql security definer set search_path = '' as $$
declare v_squad uuid;
begin
  select squad_id into v_squad from public.squad_cards where id = p_card;
  if v_squad is null then raise exception 'no_es_tuyo'; end if;
  perform public._squad_access(v_squad, true);
  delete from public.squad_card_techniques where squad_card_id = p_card and slot = p_slot;
end $$;

-- Hasta que exista el mercado (Fase 4), un administrador puede regalar técnicas para probar.
create function public.admin_grant_technique(p_squad uuid, p_technique text, p_quantity integer default 1) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if p_quantity is null or p_quantity not between 1 and 99 then raise exception 'cantidad_invalida'; end if;
  if not exists (select 1 from public.squads where id = p_squad) then raise exception 'equipo_no_existe'; end if;
  if not exists (select 1 from public.techniques where id = p_technique and is_learnable) then raise exception 'tecnica_no_existe'; end if;
  insert into public.squad_technique_stock (squad_id, technique_id, quantity) values (p_squad, p_technique, p_quantity)
  on conflict (squad_id, technique_id) do update set quantity = public.squad_technique_stock.quantity + excluded.quantity;
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'grant_technique', null,
          jsonb_build_object('equipo', p_squad, 'tecnica', p_technique, 'cantidad', p_quantity));
end $$;

-- ===== Permisos =====

revoke execute on function
  public.slot_position(text, integer), public.card_rating(integer, integer),
  public._squad_access(uuid, boolean), public._auto_lineup(uuid), public._deal_roster(uuid, uuid, integer, jsonb),
  public.admin_create_league(text, jsonb), public.open_leagues(), public.create_squad(uuid, text),
  public.my_squads(), public.squad_detail(uuid), public.rename_squad(uuid, text), public.set_formation(uuid, text),
  public.set_lineup(uuid, uuid[]), public.auto_lineup(uuid), public.teach_technique(uuid, integer, text),
  public.forget_technique(uuid, integer), public.admin_grant_technique(uuid, text, integer)
from public, anon, authenticated;

grant execute on function
  public.admin_create_league(text, jsonb), public.open_leagues(), public.create_squad(uuid, text),
  public.my_squads(), public.squad_detail(uuid), public.rename_squad(uuid, text), public.set_formation(uuid, text),
  public.set_lineup(uuid, uuid[]), public.auto_lineup(uuid), public.teach_technique(uuid, integer, text),
  public.forget_technique(uuid, integer), public.admin_grant_technique(uuid, text, integer)
to authenticated;
