-- Corrección: reemplaza solo la función de recálculo (Supabase exige WHERE en todo UPDATE).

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

revoke execute on function public.recompute_catalog() from public, anon, authenticated;
grant execute on function public.recompute_catalog() to service_role;
