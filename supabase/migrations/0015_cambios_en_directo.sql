-- Fase 9c: aviso en directo de cualquier cambio en una liga (equipos, cartas, dinero, borrado…).
-- league_events guarda solo "algo cambió" (un contador por liga): no expone datos de nadie.
-- Al borrarse la liga, su fila se borra en cascada y los clientes reciben ese DELETE.

create table public.league_events (
  league_id uuid primary key references public.leagues (id) on delete cascade,
  ver       bigint not null default 1,
  changed_at timestamptz not null default now()
);
alter table public.league_events enable row level security;
create policy league_events_select on public.league_events for select to authenticated using (public.is_league_member(league_id) or public.is_admin());
grant select on public.league_events to authenticated;
alter table public.league_events replica identity full;

create function public._touch_league() returns trigger
language plpgsql security definer set search_path = '' as $$
declare v_league uuid;
begin
  if tg_table_name = 'leagues' then v_league := coalesce(new.id, old.id);
  elsif tg_op = 'DELETE' then v_league := old.league_id;
  else v_league := new.league_id; end if;
  -- si la liga ya no existe (borrado en cascada) no hay nada que avisar
  if exists (select 1 from public.leagues where id = v_league) then
    insert into public.league_events (league_id) values (v_league)
    on conflict (league_id) do update set ver = public.league_events.ver + 1, changed_at = now();
  end if;
  return null;
end $$;

create trigger leagues_touch after update on public.leagues for each row execute function public._touch_league();
create trigger squads_touch after insert or update or delete on public.squads for each row execute function public._touch_league();
create trigger squad_cards_touch after insert or update or delete on public.squad_cards for each row execute function public._touch_league();

do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.league_events;
  end if;
end $$;
