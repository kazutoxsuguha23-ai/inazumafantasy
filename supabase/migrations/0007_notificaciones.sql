-- Notificaciones (campana de la barra superior) y pestaña de pujas.
-- Cada usuario recibe avisos de todas sus ligas; el navegador solo puede leer los suyos (y escucharlos por Realtime).

create table public.notifications (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references auth.users (id) on delete cascade,
  league_id  uuid references public.leagues (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  link       text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index notifications_user_idx on public.notifications (user_id, id desc);

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, authenticated;
grant select, insert, update, delete on public.notifications to service_role;
grant select on public.notifications to authenticated;
create policy lee_las_suyas on public.notifications for select to authenticated using (user_id = (select auth.uid()));
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.notifications;
  end if;
end $$;

create function public._money_txt(p_amount bigint) returns text
language sql immutable set search_path = '' as $$
  select case when abs(p_amount) >= 1000000 then replace(trim(to_char(round(p_amount / 1000000.0, 2), 'FM990.00')), '.', ',') || ' M'
              else to_char(p_amount, 'FM999G999G990') end;
$$;

create function public._notify(p_user uuid, p_league uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null then return; end if;
  insert into public.notifications (user_id, league_id, kind, title, body, link) values (p_user, p_league, p_kind, p_title, p_body, p_link);
  delete from public.notifications where user_id = p_user and id <= (select id from public.notifications where user_id = p_user order by id desc offset 200 limit 1);
end $$;

create function public._notify_league(p_league uuid, p_except_user uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select user_id from public.squads where league_id = p_league and user_id is distinct from p_except_user loop
    perform public._notify(u, p_league, p_kind, p_title, p_body, p_link);
  end loop;
end $$;

create function public.my_notifications(p_limit integer default 30) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare v_uid uuid := (select auth.uid());
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  return jsonb_build_object(
    'unread', (select count(*) from public.notifications where user_id = v_uid and read_at is null),
    'rows', (select coalesce(jsonb_agg(to_jsonb(x) order by x.id desc), '[]'::jsonb) from (
               select n.id, n.kind, n.title, n.body, n.link, n.league_id, n.created_at, n.read_at
                 from public.notifications n where n.user_id = v_uid order by n.id desc
                limit least(greatest(coalesce(p_limit, 30), 1), 100)) x));
end $$;

create function public.mark_notifications_read(p_ids bigint[] default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if not public.is_active() then raise exception 'cuenta_no_activa'; end if;
  update public.notifications set read_at = now()
   where user_id = (select auth.uid()) and read_at is null and (p_ids is null or id = any(p_ids));
  get diagnostics n = row_count;
  return n;
end $$;

create or replace function public._settle_auctions(p_league uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare m record; v_sc uuid; v_lname text; v_max integer := (public._league_cfg(p_league)->>'max_roster')::integer;
begin
  perform pg_advisory_xact_lock(hashtext('market:' || p_league::text));
  select name into v_lname from public.leagues where id = p_league;
  for m in select * from public.market_listings
            where league_id = p_league and auction_ends_at is not null and auction_ends_at <= now() order by auction_ends_at loop
    if m.top_squad is not null and (select count(*) from public.squad_cards where squad_id = m.top_squad) < v_max then
      insert into public.squad_cards (squad_id, league_id, card_id, acquired_for) values (m.top_squad, p_league, m.card_id, m.top_bid) returning id into v_sc;
      perform public._assign_techniques(v_sc, m.card_id);
      perform public._log_tx(m.top_squad, 'auction_win', 0, m.card_id, null, 'Puja ganada (' || m.top_bid || ')', null);
      perform public._notify((select user_id from public.squads where id = m.top_squad), p_league, 'auction_won', v_lname || ': has ganado una puja',
        'Has ganado la puja por ' || (select name from public.cards where id = m.card_id) || ' (' || public._money_txt(m.top_bid) || '). Ya está en tu plantilla.', '/liga/' || p_league || '/equipo');
    elsif m.top_squad is not null then
      perform public._log_tx(m.top_squad, 'bid_release', m.top_bid, m.card_id, null, 'Puja devuelta: plantilla llena', null);
      perform public._notify((select user_id from public.squads where id = m.top_squad), p_league, 'auction_refund', v_lname || ': puja devuelta',
        'Ganaste la puja por ' || (select name from public.cards where id = m.card_id) || ', pero tu plantilla está llena: se te ha devuelto el dinero.', '/liga/' || p_league || '/pujas');
    end if;
    delete from public.market_listings where id = m.id;
  end loop;
end $$;

create or replace function public.place_bid(p_listing uuid, p_amount bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare v_league uuid; v_sq public.squads; v_l public.market_listings; v_cfg jsonb; v_min bigint; v_expired boolean; v_first boolean; v_prev uuid; v_cname text; v_lname text;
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
  v_first := v_l.auction_ends_at is null; v_prev := v_l.top_squad;
  if v_l.top_squad is not null then
    perform public._log_tx(v_l.top_squad, 'bid_release', v_l.top_bid, v_l.card_id, null, 'Te han superado en la puja', null);
  end if;
  perform public._log_tx(v_sq.id, 'bid_hold', -p_amount, v_l.card_id, null, 'Puja', null);
  update public.market_listings
     set top_bid = p_amount, top_squad = v_sq.id,
         auction_ends_at = coalesce(auction_ends_at, now() + ((v_cfg->>'auction_minutes')::numeric * interval '1 minute'))
   where id = p_listing returning auction_ends_at into v_l.auction_ends_at;
  select name into v_cname from public.cards where id = v_l.card_id;
  select name into v_lname from public.leagues where id = v_league;
  if v_first then
    perform public._notify_league(v_league, (select auth.uid()), 'auction_opened', v_lname || ': puja abierta',
      v_sq.name || ' ha iniciado una puja por ' || v_cname || ' (' || public._money_txt(p_amount) || ').', '/liga/' || v_league || '/pujas');
  end if;
  if v_prev is not null then
    perform public._notify((select user_id from public.squads where id = v_prev), v_league, 'outbid', v_lname || ': te han superado',
      v_sq.name || ' ha pujado ' || public._money_txt(p_amount) || ' por ' || v_cname || '. Tu dinero se ha devuelto.', '/liga/' || v_league || '/pujas');
  end if;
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
      if v_top <> v_sq.id then
        perform public._notify((select user_id from public.squads where id = v_top), v_league, 'auction_closed', 'Puja cerrada',
          (select name from public.cards where id = v_card) || ' se ha fichado al precio completo; se te ha devuelto tu puja.', '/liga/' || v_league || '/pujas');
      end if;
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

revoke execute on function public._money_txt(bigint), public._notify(uuid, uuid, text, text, text, text),
  public._notify_league(uuid, uuid, text, text, text, text), public.my_notifications(integer), public.mark_notifications_read(bigint[])
from public, anon, authenticated;
grant execute on function public.my_notifications(integer), public.mark_notifications_read(bigint[]) to authenticated;
