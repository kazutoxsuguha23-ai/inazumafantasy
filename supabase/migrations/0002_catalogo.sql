-- FASE 2: catálogo de personajes (cartas), estadísticas, rarezas, técnicas y equipos oficiales.
-- Se ejecuta UNA sola vez en el SQL Editor de Supabase, después de la 0001.
begin;

-- ===== Tablas de configuración =====

create table public.games (
  code       text primary key,
  name       text not null,
  sort_order int  not null unique
);
insert into public.games (code, name, sort_order) values
  ('IE',    'Inazuma Eleven',                 1),
  ('IE2',   'Inazuma Eleven 2',               2),
  ('IE3',   'Inazuma Eleven 3',               3),
  ('GO',    'Inazuma Eleven GO',              4),
  ('CS',    'Inazuma Eleven GO Chrono Stones', 5),
  ('GX',    'Inazuma Eleven GO Galaxy',       6),
  ('ARES',  'Inazuma Eleven Ares',            7),
  ('ORION', 'Inazuma Eleven Orion',           8),
  ('VR',    'Inazuma Eleven Victory Road',    9);

create table public.rarities (
  id              text primary key check (id ~ '^[a-z_]{3,20}$'),
  name            text not null check (char_length(name) between 2 and 24),
  color           text not null check (color ~ '^#[0-9a-fA-F]{6}$'),
  sort_order      int  not null unique,
  weight          numeric not null check (weight >= 0),
  price_min       bigint  not null check (price_min >= 0),
  price_max       bigint  not null,
  stat_multiplier numeric not null check (stat_multiplier between 0.5 and 3),
  check (price_max >= price_min)
);
insert into public.rarities (id, name, color, sort_order, weight, price_min, price_max, stat_multiplier) values
  ('common',    'Común',      '#9aa4c7', 1, 40,   300000,   800000, 1.00),
  ('uncommon',  'Poco común', '#5fd38d', 2, 25,   800000,  1500000, 1.04),
  ('rare',      'Raro',       '#4aa3ff', 3, 18,  1500000,  3000000, 1.08),
  ('epic',      'Épico',      '#b06bff', 4, 10,  3000000,  6000000, 1.13),
  ('legendary', 'Legendario', '#ffb830', 5,  5,  6000000, 12000000, 1.19),
  ('mythic',    'Mítico',     '#ff5d73', 6,  2, 12000000, 25000000, 1.26);

-- ===== Catálogo global (común a todas las ligas) =====

create table public.characters (
  id   text primary key,
  name text not null
);

create table public.cards (
  id            integer primary key,                     -- número oficial de la carta
  character_id  text not null references public.characters (id),
  game_code     text not null references public.games (code),
  name          text not null,
  nickname      text,
  description   text,
  image_url     text,
  position      text not null check (position in ('POR', 'DEF', 'MED', 'DEL')),
  element       text not null check (element in ('fire', 'forest', 'mountain', 'wind')),
  gender        text,
  role          text,
  age_group     text,
  school_year   text,
  team_main     text,
  archetype     text,
  is_playable   boolean not null,
  is_active     boolean not null default true,
  in_ready_team boolean not null default false,          -- pertenece a algún equipo que puede jugar partidos
  score         numeric not null default 0,              -- puntuación interna para repartir rarezas
  rarity_id     text references public.rarities (id),
  rarity_locked boolean not null default false,          -- true si un administrador la fijó a mano
  value         bigint not null default 0 check (value >= 0),
  value_locked  boolean not null default false,
  source        text not null default 'import' check (source in ('import', 'manual')),
  updated_at    timestamptz not null default now()
);
create index cards_character_idx on public.cards (character_id);
create index cards_game_idx      on public.cards (game_code);
create index cards_position_idx  on public.cards (position);
create index cards_element_idx   on public.cards (element);
create index cards_rarity_idx    on public.cards (rarity_id);

create table public.card_statistics (
  card_id         integer primary key references public.cards (id) on delete cascade,
  power           smallint not null,
  control         smallint not null,
  technique       smallint not null,
  pressure        smallint not null,
  physical        smallint not null,
  agility         smallint not null,
  intelligence    smallint not null,
  total           integer  not null,
  leg_power        smallint, leg_control  smallint, leg_technique smallint, leg_pressure smallint,
  leg_physical     smallint, leg_agility  smallint, leg_intelligence smallint,
  leg_total        integer
);

create table public.techniques (
  id              text primary key,
  name            text not null unique,
  wiki_name       text,
  type            text not null check (type in ('shoot', 'dribble', 'block', 'catch')),
  element         text check (element in ('fire', 'forest', 'mountain', 'wind', 'void')),
  power           integer not null check (power between 1 and 999),
  power_estimated boolean not null default false,        -- la fuente no daba la potencia
  cost            integer not null check (cost >= 0),
  description     text,
  image_url       text,
  is_learnable    boolean not null default false,
  is_active       boolean not null default true,
  price           bigint  not null default 0 check (price >= 0),
  price_locked    boolean not null default false
);

create table public.card_learnsets (
  card_id      integer not null references public.cards (id) on delete cascade,
  technique_id text    not null references public.techniques (id) on delete cascade,
  learn_level  integer,
  learn_story  boolean not null default false,            -- se aprende al avanzar la historia, no por nivel
  primary key (card_id, technique_id)
);
create index card_learnsets_technique_idx on public.card_learnsets (technique_id);

create table public.official_teams (
  id              text primary key,
  name            text not null unique,
  image_url       text,
  member_count    integer not null default 0,
  character_count integer not null default 0,
  goalkeeper_count integer not null default 0,
  is_ready        boolean not null default false,        -- al menos 11 personajes y 1 portero
  is_active       boolean not null default true
);

create table public.official_team_cards (
  team_id text    not null references public.official_teams (id) on delete cascade,
  card_id integer not null references public.cards (id) on delete cascade,
  primary key (team_id, card_id)
);
create index official_team_cards_card_idx on public.official_team_cards (card_id);

-- ===== Permisos: el navegador solo lee, y solo si la cuenta está activa =====

do $$
declare t text;
begin
  foreach t in array array['games', 'rarities', 'characters', 'cards', 'card_statistics', 'techniques',
                           'card_learnsets', 'official_teams', 'official_team_cards']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
    execute format('create policy leer_cuentas_activas on public.%I for select to authenticated using ((select public.is_active()))', t);
  end loop;
end $$;

-- ===== Recalcular rarezas, valores, precios y equipos =====
-- La usa el importador (con la clave secreta) y la envuelven las funciones de administrador.

create function public.recompute_catalog() returns jsonb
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
   where s.id = t.id;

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

-- ===== Consultas del catálogo (las usa la web) =====

create function public.catalog_filters() returns jsonb
language plpgsql stable set search_path = '' as $$
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  return jsonb_build_object(
    'games',    (select coalesce(jsonb_agg(jsonb_build_object('code', code, 'name', name) order by sort_order), '[]'::jsonb) from public.games),
    'rarities', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'color', color, 'multiplier', stat_multiplier,
                                                              'weight', weight, 'price_min', price_min, 'price_max', price_max) order by sort_order), '[]'::jsonb)
                   from public.rarities),
    'teams',    (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'ready', is_ready) order by name), '[]'::jsonb)
                   from public.official_teams where is_active));
end $$;

create function public.catalog_search_cards(
  p_search text default null, p_game text default null, p_position text default null,
  p_element text default null, p_rarity text default null, p_team text default null,
  p_only_ready boolean default false, p_include_staff boolean default false,
  p_sort text default 'name', p_limit integer default 40, p_offset integer default 0)
returns table (id integer, name text, nickname text, image_url text, game_code text, "position" text,
               element text, rarity_id text, value bigint, team_main text, in_ready_team boolean,
               is_playable boolean, base_total integer, boosted_total integer, total_count bigint)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_q      text    := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if p_sort is null or p_sort not in ('name', 'value', 'total') then raise exception 'orden_invalido'; end if;
  if v_q is not null then v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;

  return query
  select c.id, c.name, c.nickname, c.image_url, c.game_code, c.position, c.element, c.rarity_id, c.value,
         c.team_main, c.in_ready_team, c.is_playable,
         coalesce(s.total, 0),
         round(coalesce(s.total, 0) * coalesce(r.stat_multiplier, 1))::integer,
         count(*) over ()
    from public.cards c
    left join public.card_statistics s on s.card_id = c.id
    left join public.rarities r on r.id = c.rarity_id
   where c.is_active
     and (coalesce(p_include_staff, false) or c.is_playable)
     and (v_q is null or c.name ilike v_q or c.nickname ilike v_q)
     and (p_game is null or c.game_code = p_game)
     and (p_position is null or c.position = p_position)
     and (p_element is null or c.element = p_element)
     and (p_rarity is null or c.rarity_id = p_rarity)
     and (p_team is null or exists (select 1 from public.official_team_cards m where m.card_id = c.id and m.team_id = p_team))
     and (not coalesce(p_only_ready, false) or c.in_ready_team)
   order by case when p_sort = 'value' then c.value end desc nulls last,
            case when p_sort = 'total' then coalesce(s.total, 0) * coalesce(r.stat_multiplier, 1) end desc nulls last,
            c.name, c.id
   limit v_limit offset v_offset;
end $$;

create function public.catalog_card_detail(p_id integer) returns jsonb
language plpgsql stable set search_path = '' as $$
declare v jsonb;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  select jsonb_build_object(
    'card', jsonb_build_object('id', c.id, 'name', c.name, 'nickname', c.nickname, 'description', c.description,
              'image_url', c.image_url, 'game_code', c.game_code, 'position', c.position, 'element', c.element,
              'gender', c.gender, 'role', c.role, 'age_group', c.age_group, 'school_year', c.school_year,
              'team_main', c.team_main, 'archetype', c.archetype, 'is_playable', c.is_playable,
              'in_ready_team', c.in_ready_team, 'rarity_id', c.rarity_id, 'rarity_locked', c.rarity_locked,
              'value', c.value, 'value_locked', c.value_locked),
    'rarity',  (select to_jsonb(r) - 'sort_order' from public.rarities r where r.id = c.rarity_id),
    'stats',   (select to_jsonb(s) - 'card_id' from public.card_statistics s where s.card_id = c.id),
    'teams',   (select coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'image_url', t.image_url, 'ready', t.is_ready)
                                          order by t.name), '[]'::jsonb)
                  from public.official_team_cards m join public.official_teams t on t.id = m.team_id
                 where m.card_id = c.id),
    'techniques', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'type', q.type, 'element', q.element,
                                                                'power', q.power, 'estimated', q.power_estimated, 'cost', q.cost,
                                                                'learn_level', l.learn_level, 'learn_story', l.learn_story, 'image_url', q.image_url,
                                                                'description', q.description)
                                             order by l.learn_level nulls last, q.name), '[]'::jsonb)
                     from public.card_learnsets l join public.techniques q on q.id = l.technique_id
                    where l.card_id = c.id and q.is_active),
    'versions', (select coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'name', o.name, 'game_code', o.game_code,
                                                              'image_url', o.image_url, 'team_main', o.team_main,
                                                              'rarity_id', o.rarity_id) order by o.game_code, o.id), '[]'::jsonb)
                   from public.cards o
                  where o.character_id = c.character_id and o.id <> c.id and o.is_active and o.is_playable))
    into v
    from public.cards c where c.id = p_id and c.is_active;
  if v is null then raise exception 'carta_no_existe'; end if;
  return v;
end $$;

create function public.catalog_teams(p_search text default null, p_only_ready boolean default false)
returns table (id text, name text, image_url text, member_count integer, character_count integer,
               goalkeeper_count integer, is_ready boolean)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare v_q text := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if v_q is not null then v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  return query
  select t.id, t.name, t.image_url, t.member_count, t.character_count, t.goalkeeper_count, t.is_ready
    from public.official_teams t
   where t.is_active and (v_q is null or t.name ilike v_q) and (not coalesce(p_only_ready, false) or t.is_ready)
   order by t.is_ready desc, t.name;
end $$;

create function public.catalog_search_techniques(
  p_search text default null, p_type text default null, p_element text default null,
  p_only_learnable boolean default true, p_limit integer default 40, p_offset integer default 0)
returns table (id text, name text, type text, element text, power integer, power_estimated boolean, cost integer,
               price bigint, description text, image_url text, learner_count bigint, total_count bigint)
language plpgsql stable set search_path = '' as $$
#variable_conflict use_column
declare
  v_limit  integer := least(greatest(coalesce(p_limit, 40), 1), 100);
  v_offset integer := greatest(coalesce(p_offset, 0), 0);
  v_q      text    := nullif(btrim(coalesce(p_search, '')), '');
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  if v_q is not null then v_q := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%'; end if;
  return query
  select q.id, q.name, q.type, q.element, q.power, q.power_estimated, q.cost, q.price, q.description, q.image_url,
         (select count(*) from public.card_learnsets l where l.technique_id = q.id),
         count(*) over ()
    from public.techniques q
   where q.is_active
     and (not coalesce(p_only_learnable, true) or q.is_learnable)
     and (v_q is null or q.name ilike v_q)
     and (p_type is null or q.type = p_type)
     and (p_element is null or q.element = p_element)
   order by q.name
   limit v_limit offset v_offset;
end $$;

-- ===== Administración del catálogo =====

create function public.admin_update_card(
  p_card integer, p_rarity text default null, p_value bigint default null, p_active boolean default null)
returns void
language plpgsql security definer set search_path = '' as $$
declare v_old public.cards;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  select * into v_old from public.cards where id = p_card for update;
  if not found then raise exception 'carta_no_existe'; end if;
  if p_rarity is not null and not exists (select 1 from public.rarities where id = p_rarity) then raise exception 'rareza_no_existe'; end if;
  if p_value is not null and p_value < 0 then raise exception 'valor_invalido'; end if;
  if p_rarity is null and p_value is null and p_active is null then return; end if;

  update public.cards
     set rarity_id     = coalesce(p_rarity, rarity_id),
         rarity_locked = rarity_locked or p_rarity is not null,
         value         = coalesce(p_value, value),
         value_locked  = value_locked or p_value is not null,
         is_active     = coalesce(p_active, is_active),
         updated_at    = now()
   where id = p_card;
  -- Si cambia si está activa, hay que recalcular equipos y reparto.
  if p_active is not null and p_active is distinct from v_old.is_active then perform public.recompute_catalog(); end if;

  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'card_update', null,
          jsonb_build_object('carta', p_card,
                             'antes', jsonb_build_object('rareza', v_old.rarity_id, 'valor', v_old.value, 'activa', v_old.is_active),
                             'despues', jsonb_build_object('rareza', p_rarity, 'valor', p_value, 'activa', p_active)));
end $$;

create function public.admin_update_rarity(
  p_id text, p_name text, p_color text, p_weight numeric, p_price_min bigint, p_price_max bigint, p_multiplier numeric)
returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_old public.rarities; v_result jsonb;
begin
  perform pg_advisory_xact_lock(hashtext('catalog'));
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  select * into v_old from public.rarities where id = p_id for update;
  if not found then raise exception 'rareza_no_existe'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 2 and 24
     or p_color is null or p_color !~ '^#[0-9a-fA-F]{6}$'
     or p_weight is null or p_weight < 0
     or p_price_min is null or p_price_min < 0 or p_price_max is null or p_price_max < p_price_min
     or p_multiplier is null or p_multiplier not between 0.5 and 3
  then raise exception 'rareza_invalida'; end if;

  update public.rarities
     set name = btrim(p_name), color = p_color, weight = p_weight, price_min = p_price_min,
         price_max = p_price_max, stat_multiplier = p_multiplier
   where id = p_id;
  v_result := public.recompute_catalog();   -- si los pesos suman 0, se deshace todo
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'rarity_update', null,
          jsonb_build_object('rareza', p_id, 'antes', to_jsonb(v_old), 'despues', jsonb_build_object(
            'name', btrim(p_name), 'color', p_color, 'weight', p_weight, 'price_min', p_price_min,
            'price_max', p_price_max, 'stat_multiplier', p_multiplier)));
  return v_result;
end $$;

create function public.admin_recompute_catalog() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_result jsonb;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  v_result := public.recompute_catalog();
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'catalog_recompute', null, v_result);
  return v_result;
end $$;

-- ===== Quién puede ejecutar cada función =====

revoke execute on function
  public.recompute_catalog(), public.catalog_filters(),
  public.catalog_search_cards(text, text, text, text, text, text, boolean, boolean, text, integer, integer),
  public.catalog_card_detail(integer), public.catalog_teams(text, boolean),
  public.catalog_search_techniques(text, text, text, boolean, integer, integer),
  public.admin_update_card(integer, text, bigint, boolean),
  public.admin_update_rarity(text, text, text, numeric, bigint, bigint, numeric),
  public.admin_recompute_catalog()
from public, anon, authenticated;

grant execute on function public.recompute_catalog() to service_role;
grant execute on function
  public.catalog_filters(),
  public.catalog_search_cards(text, text, text, text, text, text, boolean, boolean, text, integer, integer),
  public.catalog_card_detail(integer), public.catalog_teams(text, boolean),
  public.catalog_search_techniques(text, text, text, boolean, integer, integer),
  public.admin_update_card(integer, text, bigint, boolean),
  public.admin_update_rarity(text, text, text, numeric, bigint, bigint, numeric),
  public.admin_recompute_catalog()
to authenticated;

commit;
