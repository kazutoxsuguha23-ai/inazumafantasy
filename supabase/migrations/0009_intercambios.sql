-- Fase 6: intercambios entre jugadores de una liga (cartas por cartas, con dinero opcional), validados en el servidor.

alter table public.economy_transactions drop constraint economy_transactions_kind_check;
alter table public.economy_transactions add constraint economy_transactions_kind_check check (kind in
  ('initial', 'purchase_card', 'sale_card', 'purchase_technique', 'daily_income', 'adjustment', 'bid_hold', 'bid_release', 'auction_win', 'trade'));

create table public.trades (
  id          uuid primary key default gen_random_uuid(),
  league_id   uuid not null references public.leagues (id) on delete cascade,
  from_squad  uuid not null references public.squads (id) on delete cascade,
  to_squad    uuid not null references public.squads (id) on delete cascade,
  cash        bigint not null default 0,   -- > 0: paga quien propone; < 0: paga quien recibe
  message     text check (char_length(message) <= 140),
  status      text not null default 'pending' check (status in ('pending', 'accepted', 'rejected', 'cancelled', 'expired')),
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '72 hours',
  resolved_at timestamptz,
  check (from_squad <> to_squad)
);
create index trades_league_idx on public.trades (league_id, status);
create table public.trade_cards (
  trade_id uuid not null references public.trades (id) on delete cascade,
  card_id  integer not null references public.cards (id),
  side     text not null check (side in ('give', 'get')),   -- give: la entrega quien propone; get: la entrega quien recibe
  primary key (trade_id, card_id)
);

alter table public.trades enable row level security;
alter table public.trade_cards enable row level security;
create function public._is_trade_party(p_from uuid, p_to uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.squads where id in (p_from, p_to) and user_id = (select auth.uid()));
$$;
create policy trades_select on public.trades for select to authenticated using (public._is_trade_party(from_squad, to_squad));
grant select on public.trades to authenticated;
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.trades;
  end if;
end $$;
alter table public.trades replica identity full;

create function public._expire_trades(p_league uuid) returns void
language sql security definer set search_path = '' as $$
  update public.trades set status = 'expired', resolved_at = now() where league_id = p_league and status = 'pending' and expires_at <= now();
$$;

create function public._money_short(p_n bigint) returns text
language sql immutable set search_path = '' as $$
  select case when abs(p_n) >= 1000000 then round(p_n / 1000000.0, 2)::text || ' M' else p_n::text end;
$$;

-- Rellena los huecos de la alineación con jugadores del banquillo (misma posición si es posible).
create function public._fill_lineup(p_squad uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare v_form text; j integer; v_pos text; v_sc uuid;
begin
  select formation into v_form from public.squads where id = p_squad;
  for j in 1..11 loop
    continue when exists (select 1 from public.squad_lineup where squad_id = p_squad and slot = j);
    v_pos := public.slot_position(v_form, j);
    select sc.id into v_sc from public.squad_cards sc join public.cards c on c.id = sc.card_id
     where sc.squad_id = p_squad and not exists (select 1 from public.squad_lineup l where l.squad_card_id = sc.id)
     order by (c.position = v_pos) desc, c.value desc limit 1;
    exit when v_sc is null;
    insert into public.squad_lineup (squad_id, slot, squad_card_id) values (p_squad, j, v_sc);
  end loop;
end $$;

create function public.propose_trade(p_league uuid, p_to_squad uuid, p_give integer[], p_get integer[], p_cash bigint, p_message text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league); v_id uuid; v_give integer[] := coalesce(p_give, '{}'); v_get integer[] := coalesce(p_get, '{}');
        v_cash bigint := coalesce(p_cash, 0); v_mine record; v_lname text; v_to uuid;
begin
  if p_to_squad is null or p_to_squad = v_me then raise exception 'intercambio_invalido'; end if;
  select user_id into v_to from public.squads where id = p_to_squad and league_id = p_league;
  if v_to is null then raise exception 'equipo_no_existe'; end if;
  if cardinality(v_give) + cardinality(v_get) = 0 and v_cash = 0 then raise exception 'intercambio_invalido'; end if;
  if cardinality(v_give) > 8 or cardinality(v_get) > 8 or abs(v_cash) > 1000000000 then raise exception 'intercambio_invalido'; end if;
  if (select count(distinct x) from unnest(v_give || v_get) x) <> cardinality(v_give) + cardinality(v_get) then raise exception 'intercambio_invalido'; end if;
  if (select count(*) from public.squad_cards where squad_id = v_me and card_id = any(v_give)) <> cardinality(v_give) then raise exception 'carta_no_es_tuya'; end if;
  if (select count(*) from public.squad_cards where squad_id = p_to_squad and card_id = any(v_get)) <> cardinality(v_get) then raise exception 'carta_no_disponible'; end if;
  if v_cash > 0 and (select budget from public.squads where id = v_me) < v_cash then raise exception 'saldo_insuficiente'; end if;
  if v_cash < 0 and (select budget from public.squads where id = p_to_squad) < -v_cash then raise exception 'rival_sin_saldo'; end if;
  perform public._expire_trades(p_league);
  if (select count(*) from public.trades where from_squad = v_me and status = 'pending') >= 10 then raise exception 'demasiadas_propuestas'; end if;
  insert into public.trades (league_id, from_squad, to_squad, cash, message) values (p_league, v_me, p_to_squad, v_cash, nullif(btrim(p_message), ''))
  returning id into v_id;
  insert into public.trade_cards (trade_id, card_id, side) select v_id, x, 'give' from unnest(v_give) x;
  insert into public.trade_cards (trade_id, card_id, side) select v_id, x, 'get' from unnest(v_get) x;
  select s.name as sname, l.name as lname into v_mine from public.squads s join public.leagues l on l.id = s.league_id where s.id = v_me;
  perform public._notify(v_to, p_league, 'trade_proposed', v_mine.lname || ': propuesta de intercambio',
    v_mine.sname || ' te ofrece ' || cardinality(v_give) || ' carta(s) por ' || cardinality(v_get) ||
    case when v_cash > 0 then ' y ' || public._money_short(v_cash) when v_cash < 0 then ' y te pide ' || public._money_short(-v_cash) else '' end || '.',
    '/liga/' || p_league || '/intercambios');
  return v_id;
end $$;

create function public.cancel_trade(p_trade uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t record; v_to uuid;
begin
  select * into t from public.trades where id = p_trade for update;
  if t.id is null or not exists (select 1 from public.squads where id = t.from_squad and user_id = (select auth.uid())) then raise exception 'no_es_tuyo'; end if;
  if t.status <> 'pending' then return jsonb_build_object('ended', true, 'status', t.status); end if;
  update public.trades set status = 'cancelled', resolved_at = now() where id = p_trade;
  select user_id into v_to from public.squads where id = t.to_squad;
  perform public._notify(v_to, t.league_id, 'trade_cancelled', (select name from public.leagues where id = t.league_id) || ': propuesta retirada',
    (select name from public.squads where id = t.from_squad) || ' ha retirado su propuesta de intercambio.', '/liga/' || t.league_id || '/intercambios');
  return jsonb_build_object('status', 'cancelled');
end $$;

create function public.respond_trade(p_trade uuid, p_accept boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t record; v_cfg jsonb; v_from record; v_to record; v_give integer[]; v_get integer[]; v_lname text; v_n_from integer; v_n_to integer;
begin
  select * into t from public.trades where id = p_trade;
  if t.id is null then raise exception 'no_es_tuyo'; end if;
  perform pg_advisory_xact_lock(hashtext('market:' || t.league_id::text));
  select * into t from public.trades where id = p_trade for update;
  select * into v_from from public.squads where id = t.from_squad;
  select * into v_to from public.squads where id = t.to_squad;
  if v_to.user_id is distinct from (select auth.uid()) then raise exception 'no_es_tuyo'; end if;
  if t.status <> 'pending' then return jsonb_build_object('ended', true, 'status', t.status); end if;
  if t.expires_at <= now() then
    update public.trades set status = 'expired', resolved_at = now() where id = p_trade;
    return jsonb_build_object('ended', true, 'status', 'expired');
  end if;
  select name into v_lname from public.leagues where id = t.league_id;
  if not p_accept then
    update public.trades set status = 'rejected', resolved_at = now() where id = p_trade;
    perform public._notify(v_from.user_id, t.league_id, 'trade_rejected', v_lname || ': propuesta rechazada',
      v_to.name || ' ha rechazado tu propuesta de intercambio.', '/liga/' || t.league_id || '/intercambios');
    return jsonb_build_object('status', 'rejected');
  end if;

  select coalesce(array_agg(card_id) filter (where side = 'give'), '{}'), coalesce(array_agg(card_id) filter (where side = 'get'), '{}')
    into v_give, v_get from public.trade_cards where trade_id = p_trade;
  -- las cartas ya no están donde estaban: la propuesta caduca sin hacer nada
  if (select count(*) from public.squad_cards where squad_id = t.from_squad and card_id = any(v_give)) <> cardinality(v_give)
     or (select count(*) from public.squad_cards where squad_id = t.to_squad and card_id = any(v_get)) <> cardinality(v_get) then
    update public.trades set status = 'cancelled', resolved_at = now() where id = p_trade;
    perform public._notify(v_from.user_id, t.league_id, 'trade_cancelled', v_lname || ': propuesta anulada',
      'Tu propuesta a ' || v_to.name || ' ya no es válida: alguna carta cambió de dueño.', '/liga/' || t.league_id || '/intercambios');
    return jsonb_build_object('ended', true, 'status', 'cancelled');
  end if;
  v_cfg := public._league_cfg(t.league_id);
  select count(*) into v_n_from from public.squad_cards where squad_id = t.from_squad;
  select count(*) into v_n_to from public.squad_cards where squad_id = t.to_squad;
  v_n_from := v_n_from - cardinality(v_give) + cardinality(v_get);
  v_n_to := v_n_to - cardinality(v_get) + cardinality(v_give);
  if v_n_from < (v_cfg->>'min_roster')::integer or v_n_to < (v_cfg->>'min_roster')::integer then raise exception 'plantilla_minima'; end if;
  if v_n_from > (v_cfg->>'max_roster')::integer or v_n_to > (v_cfg->>'max_roster')::integer then raise exception 'plantilla_llena'; end if;

  if t.cash <> 0 then
    perform public._log_tx(t.from_squad, 'trade', -t.cash, null, null, 'Intercambio con ' || v_to.name, null);
    perform public._log_tx(t.to_squad, 'trade', t.cash, null, null, 'Intercambio con ' || v_from.name, null);
  end if;
  delete from public.squad_lineup where squad_card_id in
    (select id from public.squad_cards where league_id = t.league_id and card_id = any(v_give || v_get));
  update public.squad_cards set squad_id = t.to_squad where league_id = t.league_id and squad_id = t.from_squad and card_id = any(v_give);
  update public.squad_cards set squad_id = t.from_squad where league_id = t.league_id and squad_id = t.to_squad and card_id = any(v_get);
  perform public._fill_lineup(t.from_squad); perform public._fill_lineup(t.to_squad);
  update public.trades set status = 'accepted', resolved_at = now() where id = p_trade;
  -- otras propuestas pendientes que usaban esas cartas ya no valen
  update public.trades x set status = 'cancelled', resolved_at = now()
   where x.league_id = t.league_id and x.status = 'pending' and x.id <> p_trade
     and exists (select 1 from public.trade_cards tc where tc.trade_id = x.id and tc.card_id = any(v_give || v_get));
  perform public._notify(v_from.user_id, t.league_id, 'trade_accepted', v_lname || ': intercambio aceptado',
    v_to.name || ' ha aceptado tu propuesta de intercambio.', '/liga/' || t.league_id || '/equipo');
  return jsonb_build_object('status', 'accepted');
end $$;

create function public.league_trades(p_league uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_me uuid := public._my_squad_in(p_league);
begin
  perform public._expire_trades(p_league);
  return (select coalesce(jsonb_agg(x order by (x->>'status' = 'pending') desc, x->>'created_at' desc), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', t.id, 'status', t.status, 'cash', t.cash, 'message', t.message, 'created_at', t.created_at, 'expires_at', t.expires_at,
      'direction', case when t.from_squad = v_me then 'out' else 'in' end,
      'from_name', f.name, 'to_name', o.name,
      'give', (select coalesce(jsonb_agg(jsonb_build_object('card_id', c.id, 'name', c.name, 'image_url', c.image_url, 'position', c.position,
                  'rarity_name', r.name, 'rarity_color', r.color, 'value', c.value) order by c.value desc), '[]'::jsonb)
                 from public.trade_cards tc join public.cards c on c.id = tc.card_id join public.rarities r on r.id = c.rarity_id
                where tc.trade_id = t.id and tc.side = 'give'),
      'get', (select coalesce(jsonb_agg(jsonb_build_object('card_id', c.id, 'name', c.name, 'image_url', c.image_url, 'position', c.position,
                  'rarity_name', r.name, 'rarity_color', r.color, 'value', c.value) order by c.value desc), '[]'::jsonb)
                 from public.trade_cards tc join public.cards c on c.id = tc.card_id join public.rarities r on r.id = c.rarity_id
                where tc.trade_id = t.id and tc.side = 'get')) as x
      from public.trades t join public.squads f on f.id = t.from_squad join public.squads o on o.id = t.to_squad
     where t.league_id = p_league and (t.from_squad = v_me or t.to_squad = v_me)
       and (t.status = 'pending' or t.resolved_at > now() - interval '14 days')
     order by t.created_at desc limit 60) q);
end $$;

-- Cartas de cualquier equipo de tu liga, para armar una propuesta.
create function public.league_roster(p_league uuid, p_squad uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public._my_squad_in(p_league);
  if not exists (select 1 from public.squads where id = p_squad and league_id = p_league) then raise exception 'equipo_no_existe'; end if;
  return (select coalesce(jsonb_agg(jsonb_build_object('card_id', c.id, 'name', c.name, 'image_url', c.image_url, 'position', c.position,
            'rarity_name', r.name, 'rarity_color', r.color, 'value', c.value, 'level', sc.level) order by c.value desc), '[]'::jsonb)
            from public.squad_cards sc join public.cards c on c.id = sc.card_id join public.rarities r on r.id = c.rarity_id
           where sc.squad_id = p_squad);
end $$;

revoke execute on function
  public._is_trade_party(uuid, uuid), public._expire_trades(uuid), public._money_short(bigint), public._fill_lineup(uuid),
  public.propose_trade(uuid, uuid, integer[], integer[], bigint, text), public.cancel_trade(uuid), public.respond_trade(uuid, boolean),
  public.league_trades(uuid), public.league_roster(uuid, uuid)
from public, anon, authenticated;
grant execute on function public._is_trade_party(uuid, uuid) to authenticated;
grant execute on function
  public.propose_trade(uuid, uuid, integer[], integer[], bigint, text), public.cancel_trade(uuid), public.respond_trade(uuid, boolean),
  public.league_trades(uuid), public.league_roster(uuid, uuid)
to authenticated;
