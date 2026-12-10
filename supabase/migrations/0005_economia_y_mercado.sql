-- Fase 4: economía y mercados por liga.
--  * Mercado de jugadores y de técnicas, compartidos por la liga (Realtime sobre las tablas de ofertas).
--  * Compra atómica: la primera operación que se confirma se queda la oferta; la segunda recibe "ya_fichado".
--  * Venta al sistema, ingresos diarios sin pagos duplicados e historial económico.
--  * Todo el dinero se mueve solo con _log_tx; el saldo nunca puede ser negativo (restricción de la tabla).

alter table public.leagues add column market_next_at timestamptz not null default now();
alter table public.leagues add column last_income_date date not null default ((now() at time zone 'utc')::date);

-- Valores por defecto de los ajustes económicos; lo que una liga defina en leagues.settings los sustituye.
create function public._cfg_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'market_enabled', true, 'market_size', 12, 'market_cycle_hours', 12, 'market_markup_percent', 100,
    'market_rarity_weights', jsonb_build_object('common', 45, 'uncommon', 28, 'rare', 15, 'epic', 8, 'legendary', 3.5, 'mythic', 0.5),
    'tech_market_size', 8, 'sell_percent', 70,
    'income_percent', 2, 'income_hour_utc', 6, 'max_cash', 0,
    'min_roster', 11, 'max_roster', 30);
$$;

create function public._league_cfg(p_league uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select public._cfg_defaults() || l.settings from public.leagues l where l.id = p_league;
$$;

create table public.economy_transactions (
  id            bigint generated always as identity primary key,
  league_id     uuid not null references public.leagues (id) on delete cascade,
  squad_id      uuid not null references public.squads (id) on delete cascade,
  kind          text not null check (kind in ('initial', 'purchase_card', 'sale_card', 'purchase_technique', 'daily_income', 'adjustment')),
  amount        bigint not null,
  balance_after bigint not null check (balance_after >= 0),
  card_id       integer references public.cards (id),
  technique_id  text references public.techniques (id),
  note          text,
  ref           text,
  created_at    timestamptz not null default now(),
  unique (squad_id, ref)
);
create index economy_transactions_squad_idx on public.economy_transactions (squad_id, id desc);

create table public.market_listings (
  id        uuid primary key default gen_random_uuid(),
  league_id uuid not null references public.leagues (id) on delete cascade,
  card_id   integer not null references public.cards (id),
  price     bigint not null check (price >= 0),
  listed_at timestamptz not null default now(),
  unique (league_id, card_id)
);

create table public.technique_listings (
  id           uuid primary key default gen_random_uuid(),
  league_id    uuid not null references public.leagues (id) on delete cascade,
  technique_id text not null references public.techniques (id),
  price        bigint not null check (price >= 0),
  listed_at    timestamptz not null default now(),
  unique (league_id, technique_id)
);

-- Para las políticas de lectura: ¿participo en esta liga? (el navegador no puede leer squads directamente)
create function public.is_league_member(p_league uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.squads s where s.league_id = p_league and s.user_id = (select auth.uid()));
$$;
revoke execute on function public.is_league_member(uuid) from public, anon;
grant execute on function public.is_league_member(uuid) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['economy_transactions', 'market_listings', 'technique_listings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select, insert, update, delete on public.%I to service_role', t);
  end loop;
  -- Las ofertas las pueden leer (y escuchar por Realtime) los participantes de esa liga.
  foreach t in array array['market_listings', 'technique_listings'] loop
    execute format('grant select on public.%I to authenticated', t);
    execute format($p$create policy participantes_leen on public.%I for select to authenticated
      using ((select public.is_active()) and (select public.is_league_member(league_id)))$p$, t);
    execute format('alter table public.%I replica identity full', t);
  end loop;
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.market_listings, public.technique_listings;
  end if;
end $$;

-- ===== Utilidades internas =====

-- Único punto por el que se mueve dinero. Devuelve el saldo nuevo, o null si esa referencia ya se aplicó.
create function public._log_tx(p_squad uuid, p_kind text, p_amount bigint, p_card integer, p_tech text, p_note text, p_ref text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_bal bigint;
begin
  if p_ref is not null and exists (select 1 from public.economy_transactions where squad_id = p_squad and ref = p_ref) then
    return null;
  end if;
  begin
    update public.squads set budget = budget + p_amount where id = p_squad returning league_id, budget into v_league, v_bal;
  exception when check_violation then raise exception 'saldo_insuficiente';
  end;
  insert into public.economy_transactions (league_id, squad_id, kind, amount, balance_after, card_id, technique_id, note, ref)
  values (v_league, p_squad, p_kind, p_amount, v_bal, p_card, p_tech, p_note, p_ref);
  return v_bal;
end $$;

-- Técnicas al azar (1 a 4) de las que la carta puede aprender.
create function public._assign_techniques(p_sc uuid, p_card integer) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.squad_card_techniques (squad_card_id, slot, technique_id)
  with want as (select 1 + floor(random() * 4)::integer as n),
  pick as (select l.technique_id, row_number() over (order by random()) as rn
             from public.card_learnsets l join public.techniques t on t.id = l.technique_id and t.is_learnable and t.is_active
            where l.card_id = p_card)
  select p_sc, pick.rn, pick.technique_id from pick, want where pick.rn <= want.n;
end $$;

-- Renueva el mercado de la liga: cartas libres elegidas por rareza según los pesos, y técnicas al azar.
create function public._market_refresh(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb := public._league_cfg(p_league); v_n integer; v_w jsonb; v_tot numeric; v_x numeric;
        v_r text; v_card integer; v_value bigint; v_markup numeric;
begin
  delete from public.market_listings where league_id = p_league;
  delete from public.technique_listings where league_id = p_league;
  v_n := (v_cfg->>'market_size')::integer; v_w := v_cfg->'market_rarity_weights';
  v_markup := (v_cfg->>'market_markup_percent')::numeric;
  select coalesce(sum(coalesce((v_w->>id)::numeric, 0)), 0) into v_tot from public.rarities;
  for i in 1..v_n loop
    v_r := null; v_x := random() * v_tot;
    select id into v_r from (select id, sort_order, sum(coalesce((v_w->>id)::numeric, 0)) over (order by sort_order) as cum
                               from public.rarities) c where c.cum >= v_x order by sort_order limit 1;
    v_card := null;
    select c.id, c.value into v_card, v_value from public.cards c
     where c.rarity_id = v_r and c.is_playable and c.is_active and c.in_ready_team
       and not exists (select 1 from public.squad_cards o where o.league_id = p_league and o.card_id = c.id)
       and not exists (select 1 from public.market_listings m where m.league_id = p_league and m.card_id = c.id)
     order by random() limit 1;
    if v_card is null then   -- esa rareza se agotó: cualquier carta libre
      select c.id, c.value into v_card, v_value from public.cards c
       where c.is_playable and c.is_active and c.in_ready_team
         and not exists (select 1 from public.squad_cards o where o.league_id = p_league and o.card_id = c.id)
         and not exists (select 1 from public.market_listings m where m.league_id = p_league and m.card_id = c.id)
       order by random() limit 1;
    end if;
    exit when v_card is null;
    insert into public.market_listings (league_id, card_id, price)
    values (p_league, v_card, greatest(10000, (round(v_value * v_markup / 100.0 / 10000) * 10000)::bigint));
  end loop;
  insert into public.technique_listings (league_id, technique_id, price)
  select p_league, t.id, t.price from public.techniques t where t.is_learnable and t.is_active
   order by random() limit (v_cfg->>'tech_market_size')::integer;
  update public.leagues set market_next_at = now() + ((v_cfg->>'market_cycle_hours')::numeric * interval '1 hour')
   where id = p_league;
end $$;

-- Lo que toca hacer en una liga: renovar el mercado si ha vencido y pagar el ingreso diario si no se ha pagado.
create function public._league_tick(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb; v_l record; v_due date; v_now timestamp := (now() at time zone 'utc'); v_inc bigint; s record; v_cap bigint;
begin
  perform pg_advisory_xact_lock(hashtext('tick:' || p_league::text));
  select * into v_l from public.leagues where id = p_league and status = 'open';
  if v_l.id is null then return; end if;
  v_cfg := public._league_cfg(p_league);

  if (v_cfg->>'market_enabled')::boolean and now() >= v_l.market_next_at then
    perform public._market_refresh(p_league);
  end if;

  v_due := v_now::date;
  if v_now < v_due + ((v_cfg->>'income_hour_utc')::integer * interval '1 hour') then v_due := v_due - 1; end if;
  if v_due > v_l.last_income_date then
    v_cap := (v_cfg->>'max_cash')::bigint;
    for s in select sq.id, sq.budget, (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = sq.id) as val
               from public.squads sq where sq.league_id = p_league loop
      v_inc := floor(s.val * (v_cfg->>'income_percent')::numeric / 100.0)::bigint;
      if v_cap > 0 then v_inc := least(v_inc, greatest(v_cap - s.budget, 0)); end if;
      if v_inc > 0 then perform public._log_tx(s.id, 'daily_income', v_inc, null, null, 'Ingreso diario', 'income:' || v_due::text); end if;
    end loop;
    update public.leagues set last_income_date = v_due where id = p_league;
  end if;
end $$;

-- La llama el flujo programado de GitHub Actions (clave secreta): no depende de que haya gente conectada.
create function public.league_tick_all() returns integer
language plpgsql security definer set search_path = '' as $$
declare l record; n integer := 0;
begin
  for l in select id from public.leagues where status = 'open' loop
    perform public._league_tick(l.id); n := n + 1;
  end loop;
  return n;
end $$;

-- ===== Equipos: el reparto inicial queda en el historial =====

create or replace function public.create_squad(p_league uuid, p_name text) returns uuid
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
  insert into public.squads (league_id, user_id, name, budget) values (p_league, v_uid, btrim(p_name), 0) returning id into v_id;
  perform public._log_tx(v_id, 'initial', (v_set->>'initial_budget')::bigint, null, null, 'Presupuesto inicial', 'initial');
  perform public._deal_roster(v_id, p_league, (v_set->>'roster_size')::integer, v_set->'min_per_position');
  perform public._auto_lineup(v_id);
  return v_id;
end $$;

-- ===== Mercado (lo que ve y hace el jugador) =====

create function public._my_squad_in(p_league uuid) returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  select id into v_id from public.squads where league_id = p_league and user_id = (select auth.uid());
  if v_id is null then raise exception 'no_eres_miembro'; end if;
  return v_id;
end $$;

create function public.market_state(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sq uuid := public._my_squad_in(p_league); v_cfg jsonb;
begin
  perform public._league_tick(p_league);     -- renovación y pagos "perezosos": también ocurren sin el flujo programado
  v_cfg := public._league_cfg(p_league);
  return (select jsonb_build_object(
    'enabled', (v_cfg->>'market_enabled')::boolean, 'next_refresh_at', l.market_next_at,
    'squad_id', v_sq, 'budget', s.budget, 'cfg', v_cfg, 'sell_percent', (v_cfg->>'sell_percent')::numeric,
    'roster', jsonb_build_object('count', (select count(*) from public.squad_cards where squad_id = v_sq),
                                 'min', (v_cfg->>'min_roster')::integer, 'max', (v_cfg->>'max_roster')::integer),
    'cards', (select coalesce(jsonb_agg(jsonb_build_object(
                'listing_id', m.id, 'price', m.price, 'card_id', c.id, 'name', c.name, 'nickname', c.nickname,
                'image_url', c.image_url, 'position', c.position, 'element', c.element, 'game_code', c.game_code,
                'team_main', c.team_main, 'rarity_id', r.id, 'rarity_name', r.name, 'rarity_color', r.color,
                'value', c.value, 'rating', public.card_rating(c.id, 1)) order by r.sort_order desc, m.price desc), '[]'::jsonb)
                from public.market_listings m join public.cards c on c.id = m.card_id join public.rarities r on r.id = c.rarity_id
               where m.league_id = p_league),
    'techniques', (select coalesce(jsonb_agg(jsonb_build_object(
                'listing_id', tl.id, 'price', tl.price, 'id', t.id, 'name', t.name, 'type', t.type, 'element', t.element,
                'power', t.power, 'owned', coalesce(k.quantity, 0)) order by tl.price desc), '[]'::jsonb)
                from public.technique_listings tl join public.techniques t on t.id = tl.technique_id
                left join public.squad_technique_stock k on k.squad_id = v_sq and k.technique_id = t.id
               where tl.league_id = p_league))
    from public.leagues l, public.squads s where l.id = p_league and s.id = v_sq);
end $$;

create function public.buy_card(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_sq public.squads; v_cfg jsonb; v_card integer; v_price bigint; v_sc uuid; v_bal bigint;
begin
  select league_id into v_league from public.market_listings where id = p_listing;
  if v_league is null then raise exception 'ya_fichado'; end if;
  perform public._my_squad_in(v_league);
  select * into v_sq from public.squads where league_id = v_league and user_id = (select auth.uid()) for update;   -- serializa mis operaciones
  v_cfg := public._league_cfg(v_league);
  if not (v_cfg->>'market_enabled')::boolean then raise exception 'mercado_cerrado'; end if;
  if (select count(*) from public.squad_cards where squad_id = v_sq.id) >= (v_cfg->>'max_roster')::integer then raise exception 'plantilla_llena'; end if;
  begin
    -- el borrado es la "reserva": solo una operación puede borrar la fila; la otra espera y no encuentra nada
    delete from public.market_listings where id = p_listing returning card_id, price into v_card, v_price;
    if v_card is null then raise exception 'ya_fichado'; end if;
    if v_sq.budget < v_price then raise exception 'saldo_insuficiente'; end if;
    insert into public.squad_cards (squad_id, league_id, card_id, acquired_for) values (v_sq.id, v_league, v_card, v_price) returning id into v_sc;
  exception when unique_violation then raise exception 'ya_fichado';
  end;
  perform public._assign_techniques(v_sc, v_card);
  v_bal := public._log_tx(v_sq.id, 'purchase_card', -v_price, v_card, null, null, null);
  return jsonb_build_object('squad_card_id', v_sc, 'card_id', v_card, 'price', v_price, 'budget', v_bal);
end $$;

create function public.sell_card(p_card uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_sq public.squads; v_card integer; v_value bigint; v_cfg jsonb; v_price bigint; v_bal bigint; v_sid uuid;
begin
  select squad_id into v_sid from public.squad_cards where id = p_card;
  if v_sid is null then raise exception 'no_es_tuyo'; end if;
  perform public._squad_access(v_sid, true);
  select * into v_sq from public.squads where id = v_sid for update;
  v_cfg := public._league_cfg(v_sq.league_id);
  if (select count(*) from public.squad_cards where squad_id = v_sid) <= (v_cfg->>'min_roster')::integer then raise exception 'plantilla_minima'; end if;
  delete from public.squad_cards where id = p_card and squad_id = v_sid returning card_id into v_card;
  if v_card is null then raise exception 'no_es_tuyo'; end if;
  select value into v_value from public.cards where id = v_card;
  v_price := (round(v_value * (v_cfg->>'sell_percent')::numeric / 100.0 / 10000) * 10000)::bigint;
  v_bal := public._log_tx(v_sid, 'sale_card', v_price, v_card, null, null, null);
  return jsonb_build_object('price', v_price, 'budget', v_bal);
end $$;

create function public.buy_technique(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_sq public.squads; v_tech text; v_price bigint; v_bal bigint;
begin
  select league_id into v_league from public.technique_listings where id = p_listing;
  if v_league is null then raise exception 'ya_fichado'; end if;
  perform public._my_squad_in(v_league);
  select * into v_sq from public.squads where league_id = v_league and user_id = (select auth.uid()) for update;
  if not (public._league_cfg(v_league)->>'market_enabled')::boolean then raise exception 'mercado_cerrado'; end if;
  delete from public.technique_listings where id = p_listing returning technique_id, price into v_tech, v_price;
  if v_tech is null then raise exception 'ya_fichado'; end if;
  if v_sq.budget < v_price then raise exception 'saldo_insuficiente'; end if;
  insert into public.squad_technique_stock (squad_id, technique_id, quantity) values (v_sq.id, v_tech, 1)
  on conflict (squad_id, technique_id) do update set quantity = public.squad_technique_stock.quantity + 1;
  v_bal := public._log_tx(v_sq.id, 'purchase_technique', -v_price, null, v_tech, null, null);
  return jsonb_build_object('technique_id', v_tech, 'price', v_price, 'budget', v_bal);
end $$;

create function public.economy_history(p_league uuid, p_limit integer default 50) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_sq uuid := public._my_squad_in(p_league);
begin
  return jsonb_build_object(
    'budget', (select budget from public.squads where id = v_sq),
    'income_percent', (public._league_cfg(p_league)->>'income_percent')::numeric,
    'team_value', (select coalesce(sum(c.value), 0) from public.squad_cards sc join public.cards c on c.id = sc.card_id where sc.squad_id = v_sq),
    'rows', (select coalesce(jsonb_agg(x order by x.id desc), '[]'::jsonb) from (
        select e.id, e.kind, e.amount, e.balance_after, e.note, e.created_at, c.name as card_name, t.name as technique_name
          from public.economy_transactions e left join public.cards c on c.id = e.card_id left join public.techniques t on t.id = e.technique_id
         where e.squad_id = v_sq order by e.id desc limit least(greatest(coalesce(p_limit, 50), 1), 200)) x));
end $$;

-- ===== Administración =====

create function public.admin_update_league_settings(p_league uuid, p_settings jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare k text; v jsonb; v_num numeric; v_ok boolean; v_new jsonb;
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  if p_settings is null or jsonb_typeof(p_settings) <> 'object' then raise exception 'ajustes_invalidos'; end if;
  for k, v in select key, value from jsonb_each(p_settings) loop
    v_num := case when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric end;
    if k = 'market_enabled' then v_ok := jsonb_typeof(v) = 'boolean';
    elsif k = 'market_rarity_weights' then
      v_ok := jsonb_typeof(v) = 'object'
        and not exists (select 1 from jsonb_each(v) e where e.key not in (select id from public.rarities)
                        or case when jsonb_typeof(e.value) = 'number' then (e.value #>> '{}')::numeric < 0 else true end)
        and (select coalesce(sum((e.value #>> '{}')::numeric), 0) from jsonb_each(v) e) > 0;
    else
      v_ok := v_num is not null and exists (select 1 from (values
        ('market_size', 1, 40), ('tech_market_size', 0, 20), ('market_cycle_hours', 0.25, 168), ('market_markup_percent', 50, 300),
        ('sell_percent', 0, 100), ('income_percent', 0, 20), ('income_hour_utc', 0, 23), ('max_cash', 0, 1000000000),
        ('min_roster', 11, 30), ('max_roster', 11, 60), ('initial_budget', 0, 1000000000), ('roster_size', 11, 40)) r(key, lo, hi)
        where r.key = k and v_num between r.lo and r.hi);
    end if;
    if not v_ok then raise exception 'ajustes_invalidos'; end if;
  end loop;
  v_new := public._cfg_defaults() || (select settings from public.leagues where id = p_league) || p_settings;
  if (v_new->>'min_roster')::integer > (v_new->>'max_roster')::integer
     or (v_new->>'roster_size')::integer > (v_new->>'max_roster')::integer
     or (v_new->>'roster_size')::integer < (v_new->>'min_roster')::integer then raise exception 'ajustes_invalidos'; end if;
  update public.leagues set settings = settings || p_settings,
         market_next_at = case when p_settings ? 'market_cycle_hours' or p_settings ? 'market_enabled' then now() else market_next_at end
   where id = p_league;
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'league_settings', null, jsonb_build_object('liga', p_league, 'ajustes', p_settings));
end $$;

create function public.admin_market_refresh(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception 'solo_admin'; end if;
  if not exists (select 1 from public.leagues where id = p_league) then raise exception 'liga_no_disponible'; end if;
  perform pg_advisory_xact_lock(hashtext('tick:' || p_league::text));
  perform public._market_refresh(p_league);
  insert into public.admin_audit_logs (admin_id, action, target_id, details)
  values ((select auth.uid()), 'market_refresh', null, jsonb_build_object('liga', p_league));
end $$;

-- ===== Permisos =====

revoke execute on function
  public._cfg_defaults(), public._league_cfg(uuid), public._log_tx(uuid, text, bigint, integer, text, text, text),
  public._assign_techniques(uuid, integer), public._market_refresh(uuid), public._league_tick(uuid), public.league_tick_all(),
  public.create_squad(uuid, text), public._my_squad_in(uuid), public.market_state(uuid), public.buy_card(uuid), public.sell_card(uuid),
  public.buy_technique(uuid), public.economy_history(uuid, integer), public.admin_update_league_settings(uuid, jsonb),
  public.admin_market_refresh(uuid)
from public, anon, authenticated;

grant execute on function public.league_tick_all() to service_role;
grant execute on function
  public.create_squad(uuid, text), public.market_state(uuid), public.buy_card(uuid), public.sell_card(uuid),
  public.buy_technique(uuid), public.economy_history(uuid, integer), public.admin_update_league_settings(uuid, jsonb),
  public.admin_market_refresh(uuid)
to authenticated;
