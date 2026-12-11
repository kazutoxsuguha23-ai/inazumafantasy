-- Fase 4 (revisión): pujas de 15 minutos, jugadores en cualquier posición (con penalización) y ajustes nuevos.
--  * Cada oferta del mercado se puede fichar al precio completo o abrir una puja; gana la puja más alta al terminar el tiempo.
--  * El dinero pujado queda retenido (se devuelve si te superan); así el saldo nunca puede quedar negativo.
--  * El once admite a cualquier jugador en cualquier hueco: fuera de su posición puntuará menos (la penalización se aplica en la Fase 7).

alter table public.market_listings add column auction_ends_at timestamptz;
alter table public.market_listings add column top_bid bigint;
alter table public.market_listings add column top_squad uuid references public.squads (id) on delete set null;
alter table public.market_listings add constraint market_listings_auction_chk check ((auction_ends_at is null) = (top_bid is null));

alter table public.economy_transactions drop constraint economy_transactions_kind_check;
alter table public.economy_transactions add constraint economy_transactions_kind_check check (kind in
  ('initial', 'purchase_card', 'sale_card', 'purchase_technique', 'daily_income', 'adjustment', 'bid_hold', 'bid_release', 'auction_win'));

-- Ajustes por defecto (incluye pujas y penalización fuera de posición)
create or replace function public._cfg_defaults() returns jsonb
language sql immutable set search_path = '' as $$
  select jsonb_build_object(
    'market_enabled', true, 'market_size', 12, 'market_cycle_hours', 12, 'market_markup_percent', 100,
    'market_rarity_weights', jsonb_build_object('common', 45, 'uncommon', 28, 'rare', 15, 'epic', 8, 'legendary', 3.5, 'mythic', 0.5),
    'tech_market_size', 8, 'sell_percent', 70,
    'income_percent', 2, 'income_hour_utc', 6, 'max_cash', 0,
    'min_roster', 11, 'max_roster', 30,
    'auction_minutes', 15, 'auction_min_percent', 50, 'auction_min_raise', 10000, 'out_of_position_penalty', 10);
$$;

-- Cierra las pujas vencidas: la carta pasa al mejor postor (su dinero ya estaba retenido).
create function public._settle_auctions(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m record; v_sc uuid; v_max integer := (public._league_cfg(p_league)->>'max_roster')::integer;
begin
  perform pg_advisory_xact_lock(hashtext('market:' || p_league::text));
  for m in select * from public.market_listings
            where league_id = p_league and auction_ends_at is not null and auction_ends_at <= now() order by auction_ends_at loop
    if m.top_squad is not null and (select count(*) from public.squad_cards where squad_id = m.top_squad) < v_max then
      insert into public.squad_cards (squad_id, league_id, card_id, acquired_for) values (m.top_squad, p_league, m.card_id, m.top_bid) returning id into v_sc;
      perform public._assign_techniques(v_sc, m.card_id);
      perform public._log_tx(m.top_squad, 'auction_win', 0, m.card_id, null, 'Puja ganada (' || m.top_bid || ')', null);
    elsif m.top_squad is not null then
      perform public._log_tx(m.top_squad, 'bid_release', m.top_bid, m.card_id, null, 'Puja devuelta: plantilla llena', null);
    end if;
    delete from public.market_listings where id = m.id;
  end loop;
end $$;

create function public.place_bid(p_listing uuid, p_amount bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_sq public.squads; v_l public.market_listings; v_cfg jsonb; v_min bigint; v_expired boolean;
begin
  select league_id into v_league from public.market_listings where id = p_listing;
  if v_league is null then raise exception 'ya_fichado'; end if;
  perform public._my_squad_in(v_league);
  perform pg_advisory_xact_lock(hashtext('market:' || v_league::text));   -- un solo movimiento de mercado a la vez por liga
  v_expired := exists (select 1 from public.market_listings where id = p_listing and auction_ends_at is not null and auction_ends_at <= now());
  perform public._settle_auctions(v_league);
  select * into v_l from public.market_listings where id = p_listing;
  if v_l.id is null then
    if v_expired then return jsonb_build_object('ended', true); end if;   -- se devuelve (no se lanza error) para que el cierre de la puja se guarde
    raise exception 'ya_fichado';
  end if;
  v_cfg := public._league_cfg(v_league);
  if not (v_cfg->>'market_enabled')::boolean then raise exception 'mercado_cerrado'; end if;
  select * into v_sq from public.squads where league_id = v_league and user_id = (select auth.uid());
  if (select count(*) from public.squad_cards where squad_id = v_sq.id) >= (v_cfg->>'max_roster')::integer then raise exception 'plantilla_llena'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'puja_invalida'; end if;
  if p_amount >= v_l.price then raise exception 'usa_fichar'; end if;
  if v_l.auction_ends_at is null then
    v_min := (ceil(v_l.price * (v_cfg->>'auction_min_percent')::numeric / 100.0 / 10000) * 10000)::bigint;
    if p_amount < v_min then raise exception 'puja_baja'; end if;
  else
    if v_l.top_squad = v_sq.id then raise exception 'ya_eres_el_mejor'; end if;
    if p_amount < v_l.top_bid + (v_cfg->>'auction_min_raise')::bigint then raise exception 'puja_baja'; end if;
  end if;
  if v_sq.budget < p_amount then raise exception 'saldo_insuficiente'; end if;
  if v_l.top_squad is not null then
    perform public._log_tx(v_l.top_squad, 'bid_release', v_l.top_bid, v_l.card_id, null, 'Te han superado en la puja', null);
  end if;
  perform public._log_tx(v_sq.id, 'bid_hold', -p_amount, v_l.card_id, null, 'Puja', null);
  update public.market_listings
     set top_bid = p_amount, top_squad = v_sq.id,
         auction_ends_at = coalesce(auction_ends_at, now() + ((v_cfg->>'auction_minutes')::numeric * interval '1 minute'))
   where id = p_listing returning auction_ends_at into v_l.auction_ends_at;
  return jsonb_build_object('top_bid', p_amount, 'ends_at', v_l.auction_ends_at);
end $$;

create or replace function public.buy_card(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_sq public.squads; v_cfg jsonb; v_card integer; v_price bigint; v_sc uuid; v_bal bigint;
        v_top uuid; v_topbid bigint; v_cur bigint; v_expired boolean;
begin
  select league_id into v_league from public.market_listings where id = p_listing;
  if v_league is null then raise exception 'ya_fichado'; end if;
  perform public._my_squad_in(v_league);
  perform pg_advisory_xact_lock(hashtext('market:' || v_league::text));
  v_expired := exists (select 1 from public.market_listings where id = p_listing and auction_ends_at is not null and auction_ends_at <= now());
  perform public._settle_auctions(v_league);
  if not exists (select 1 from public.market_listings where id = p_listing) then
    if v_expired then return jsonb_build_object('ended', true); end if;
    raise exception 'ya_fichado';
  end if;
  select * into v_sq from public.squads where league_id = v_league and user_id = (select auth.uid()) for update;
  v_cfg := public._league_cfg(v_league);
  if not (v_cfg->>'market_enabled')::boolean then raise exception 'mercado_cerrado'; end if;
  if (select count(*) from public.squad_cards where squad_id = v_sq.id) >= (v_cfg->>'max_roster')::integer then raise exception 'plantilla_llena'; end if;
  begin
    delete from public.market_listings where id = p_listing returning card_id, price, top_squad, top_bid into v_card, v_price, v_top, v_topbid;
    if v_card is null then raise exception 'ya_fichado'; end if;
    if v_top is not null then   -- pagar el precio completo cierra la puja y devuelve el dinero retenido
      perform public._log_tx(v_top, 'bid_release', v_topbid, v_card, null, 'La carta se ha fichado al precio completo', null);
    end if;
    select budget into v_cur from public.squads where id = v_sq.id;
    if v_cur < v_price then raise exception 'saldo_insuficiente'; end if;
    insert into public.squad_cards (squad_id, league_id, card_id, acquired_for) values (v_sq.id, v_league, v_card, v_price) returning id into v_sc;
  exception when unique_violation then raise exception 'ya_fichado';
  end;
  perform public._assign_techniques(v_sc, v_card);
  v_bal := public._log_tx(v_sq.id, 'purchase_card', -v_price, v_card, null, null, null);
  return jsonb_build_object('squad_card_id', v_sc, 'card_id', v_card, 'price', v_price, 'budget', v_bal);
end $$;

-- Renovación y ciclo: respetan las pujas en curso y las cierran al vencer
create or replace function public._market_refresh(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb := public._league_cfg(p_league); v_n integer; v_w jsonb; v_tot numeric; v_x numeric;
        v_r text; v_card integer; v_value bigint; v_markup numeric;
begin
  delete from public.market_listings where league_id = p_league and auction_ends_at is null;   -- las pujas en curso se respetan
  delete from public.technique_listings where league_id = p_league;
  v_n := (v_cfg->>'market_size')::integer - (select count(*) from public.market_listings where league_id = p_league); v_w := v_cfg->'market_rarity_weights';
  v_markup := (v_cfg->>'market_markup_percent')::numeric;
  select coalesce(sum(coalesce((v_w->>id)::numeric, 0)), 0) into v_tot from public.rarities;
  for i in 1..greatest(v_n, 0) loop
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

create or replace function public._league_tick(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_cfg jsonb; v_l record; v_due date; v_now timestamp := (now() at time zone 'utc'); v_inc bigint; s record; v_cap bigint;
begin
  perform pg_advisory_xact_lock(hashtext('tick:' || p_league::text));
  select * into v_l from public.leagues where id = p_league and status = 'open';
  if v_l.id is null then return; end if;
  v_cfg := public._league_cfg(p_league);
  perform public._settle_auctions(p_league);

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

create or replace function public.market_state(p_league uuid) returns jsonb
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
                'value', c.value, 'rating', public.card_rating(c.id, 1),
                'auction', case when m.auction_ends_at is null then null else jsonb_build_object(
                    'ends_at', m.auction_ends_at, 'top_bid', m.top_bid, 'top_is_me', m.top_squad = v_sq, 'top_name', ts.name) end,
                'min_bid', case when m.auction_ends_at is null
                    then (ceil(m.price * (v_cfg->>'auction_min_percent')::numeric / 100.0 / 10000) * 10000)::bigint
                    else m.top_bid + (v_cfg->>'auction_min_raise')::bigint end) order by r.sort_order desc, m.price desc), '[]'::jsonb)
                from public.market_listings m join public.cards c on c.id = m.card_id join public.rarities r on r.id = c.rarity_id
                left join public.squads ts on ts.id = m.top_squad
               where m.league_id = p_league),
    'techniques', (select coalesce(jsonb_agg(jsonb_build_object(
                'listing_id', tl.id, 'price', tl.price, 'id', t.id, 'name', t.name, 'type', t.type, 'element', t.element,
                'power', t.power, 'owned', coalesce(k.quantity, 0)) order by tl.price desc), '[]'::jsonb)
                from public.technique_listings tl join public.techniques t on t.id = tl.technique_id
                left join public.squad_technique_stock k on k.squad_id = v_sq and k.technique_id = t.id
               where tl.league_id = p_league))
    from public.leagues l, public.squads s where l.id = p_league and s.id = v_sq);
end $$;

create or replace function public.admin_update_league_settings(p_league uuid, p_settings jsonb) returns void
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
        ('auction_minutes', 1, 1440), ('auction_min_percent', 10, 99), ('auction_min_raise', 1, 100000000), ('out_of_position_penalty', 0, 100),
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

create or replace function public.squad_detail(p_squad uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_res jsonb;
begin
  perform public._squad_access(p_squad, false);
  select jsonb_build_object(
    'squad', jsonb_build_object('id', s.id, 'name', s.name, 'league_id', s.league_id, 'league_name', l.name,
                                'budget', s.budget, 'formation', s.formation,
                                'out_of_position_penalty', (public._league_cfg(s.league_id)->>'out_of_position_penalty')::integer),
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

-- ===== Alineación libre: cualquier jugador en cualquier hueco =====

-- Recoloca a los titulares tras cambiar de formación: cada uno en un hueco de su posición si lo hay; el resto, en los huecos que sobren.
create function public._refit_lineup(p_squad uuid, p_formation text) returns void
language plpgsql security definer set search_path = '' as $$
declare r record; v_x uuid; v_slots uuid[] := array_fill(null::uuid, array[11]); v_left uuid[] := '{}'; j integer; v_done boolean;
begin
  for r in select l.squad_card_id as id, c.position as pos
             from public.squad_lineup l join public.squad_cards sc on sc.id = l.squad_card_id join public.cards c on c.id = sc.card_id
            where l.squad_id = p_squad order by l.slot loop
    v_done := false;
    for j in 1..11 loop
      if v_slots[j] is null and public.slot_position(p_formation, j) = r.pos then v_slots[j] := r.id; v_done := true; exit; end if;
    end loop;
    if not v_done then v_left := v_left || r.id; end if;
  end loop;
  foreach v_x in array v_left loop
    for j in 1..11 loop
      if v_slots[j] is null then v_slots[j] := v_x; exit; end if;
    end loop;
  end loop;
  delete from public.squad_lineup where squad_id = p_squad;
  insert into public.squad_lineup (squad_id, slot, squad_card_id)
  select p_squad, g, v_slots[g] from generate_series(1, 11) g where v_slots[g] is not null;
end $$;

create or replace function public.set_formation(p_squad uuid, p_formation text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform public._squad_access(p_squad, true);
  if not exists (select 1 from public.formations where code = p_formation) then raise exception 'formacion_no_existe'; end if;
  update public.squads set formation = p_formation where id = p_squad;
  perform public._refit_lineup(p_squad, p_formation);
end $$;

-- p_cards: exactamente 11 entradas en orden de hueco; null = hueco vacío. Fuera de su posición se permite (puntúa menos).
create or replace function public.set_lineup(p_squad uuid, p_cards uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
declare v_i integer;
begin
  perform public._squad_access(p_squad, true);
  if p_cards is null or coalesce(array_length(p_cards, 1), 0) <> 11 then raise exception 'alineacion_invalida'; end if;
  if (select count(x) from unnest(p_cards) x where x is not null)
     <> (select count(distinct x) from unnest(p_cards) x where x is not null) then
    raise exception 'carta_repetida'; end if;
  for v_i in 1..11 loop
    continue when p_cards[v_i] is null;
    if not exists (select 1 from public.squad_cards where id = p_cards[v_i] and squad_id = p_squad) then raise exception 'carta_no_es_tuya'; end if;
  end loop;
  delete from public.squad_lineup where squad_id = p_squad;
  insert into public.squad_lineup (squad_id, slot, squad_card_id)
  select p_squad, g, p_cards[g] from generate_series(1, 11) g where p_cards[g] is not null;
end $$;


-- ===== Permisos =====
revoke execute on function public._settle_auctions(uuid), public.place_bid(uuid, bigint), public._refit_lineup(uuid, text)
from public, anon, authenticated;
grant execute on function public.place_bid(uuid, bigint) to authenticated;
