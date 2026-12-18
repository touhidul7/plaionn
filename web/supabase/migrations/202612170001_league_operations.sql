begin;

alter table public.leagues add column sandbox boolean not null default false,
 add column primary_host text, add column host_verified boolean not null default false;
create unique index leagues_primary_host on public.leagues(lower(primary_host));
-- Preserve the QA records and exclude only the named test league from live totals.
update public.leagues set sandbox = true where id='3962ab3c-8777-42d6-889b-dc195d9e309b';
alter table public.league_memberships drop constraint if exists league_memberships_role_check;
alter table public.league_memberships add constraint league_memberships_role_check
 check(role in ('commissioner','captain','player','timekeeper','referee','finance','media','league_admin','finance_manager'));
-- Only the server-side access manager may synchronize these three league roles.
-- Keep independently assigned staff and all player or captain memberships intact.
create function public.sync_admin_memberships(target_user uuid, previous_grants jsonb, desired_grants jsonb)
returns void language sql security definer set search_path='' as $$
  with roles(label, role) as (
    values ('Commissioner','commissioner'),('League Admin','league_admin'),('Finance Manager','finance_manager')
  ), desired as (
    select distinct (g->>'leagueId')::uuid as league_id, r.role
    from jsonb_array_elements(desired_grants) g join roles r on r.label=g->>'role'
    where nullif(g->>'leagueId','') is not null
  ), removed as (
    delete from public.league_memberships m
    using jsonb_array_elements(previous_grants) g, roles r
    where m.user_id=target_user and m.role=r.role and r.label=g->>'role'
      and m.league_id::text=g->>'leagueId'
      and not exists(select 1 from desired d where d.league_id=m.league_id and d.role=m.role)
  )
  insert into public.league_memberships(league_id,user_id,role)
    select league_id,target_user,role from desired on conflict do nothing;
$$;
revoke all on function public.sync_admin_memberships(uuid,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.sync_admin_memberships(uuid,jsonb,jsonb) to service_role;

alter table public.games add column competition_stage text not null default 'regular'
 check(competition_stage in ('regular','playoffs'));

-- Resolve existing hosted primary names only when unambiguous. Custom domains remain proposals.
do $$
declare r record; host_name text;
begin
 for r in select distinct on(league_id) league_id,message from public.league_announcements
   where title='__LEAGUE_META__' order by league_id,created_at desc loop
  begin
   host_name:=lower(r.message::jsonb->>'primaryDomain');
   if r.message::jsonb->>'status'='Demo' then update public.leagues set sandbox=true where id=r.league_id; end if;
   if host_name is not null and not exists(select 1 from public.leagues l where l.id<>r.league_id
    and left(regexp_replace(lower(l.name),'[^a-z0-9]','','g'),10)||'.plaionn.brittosoft.online'=host_name) then
    update public.leagues set primary_host=host_name,host_verified=host_name ~ '^[a-z0-9-]+[.]plaionn[.]brittosoft[.]online$'
     where id=r.league_id;
   end if;
  exception when invalid_text_representation then continue;
   when unique_violation then update public.leagues set host_verified=false where lower(primary_host)=host_name;
  end;
 end loop;
end; $$;

create or replace function public.get_league_staff_members(target_league uuid)
returns table (
  user_id uuid,
  email text,
  role text
)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  if auth.uid() is null or not public.is_league_commissioner(target_league) then
    raise exception using errcode='42501', message='Only league commissioners may view staff members';
  end if;

  return query
  select m.user_id, coalesce(u.email::text, 'Anonymous user') as email, m.role
  from public.league_memberships m
  left join auth.users u on u.id = m.user_id
  where m.league_id = target_league
    and m.role in ('commissioner', 'referee', 'timekeeper', 'finance', 'media', 'finance_manager', 'league_admin')
  order by
    case m.role
      when 'commissioner' then 1
      when 'finance' then 2
      when 'referee' then 3
      when 'timekeeper' then 4
      when 'media' then 5
      else 6
    end,
    u.email;
end;
$$;

create table public.sandbox_inbox (
 id uuid primary key default gen_random_uuid(), league_id uuid not null references public.leagues(id),
 recipient text not null, subject text not null, created_at timestamptz not null default now()
);
alter table public.sandbox_inbox enable row level security;
grant select, insert on public.sandbox_inbox to service_role;

create function public.setup_league(league_name text, host_name text, season_name text,
 commissioner_id uuid, recipient text, test_mode boolean, managed boolean, metadata jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare lid uuid;
begin
 insert into public.leagues(name,primary_host,host_verified,sandbox)
 values(league_name,lower(host_name),managed,test_mode) returning id into lid;
 insert into public.seasons(league_id,name) values(lid,season_name);
 insert into public.league_memberships(league_id,user_id,role) values(lid,commissioner_id,'commissioner');
 insert into public.league_announcements(league_id,title,message,expires_at)
 values(lid,'__LEAGUE_META__',metadata::text,'2000-01-01');
 if test_mode then
   insert into public.sandbox_inbox(league_id,recipient,subject) values(lid,recipient,'Commissioner invitation');
 end if;
 return lid;
end; $$;
revoke all on function public.setup_league from public,anon,authenticated;
grant execute on function public.setup_league to service_role;

-- Retry keys are scoped to a team entry. An unclaimed profile is never identified by name alone.
create table public.roster_contacts (
 membership_id uuid primary key references public.roster_memberships(id) on delete cascade,
 email text
);
alter table public.roster_contacts enable row level security;
grant select,update,insert on public.roster_contacts to service_role;

create function public.save_admin_roster(target_league uuid, target_division uuid, items jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare item jsonb; club uuid; entry uuid; person uuid; membership uuid; mail text; num int;
 member_name text; old_mail text; saved int:=0; account uuid; division uuid;
begin
 if auth.uid() is null or not public.is_league_commissioner(target_league) then
  raise exception using errcode='42501',message='ACCESS_REQUIRED';
 end if;
 perform 1 from public.leagues where id=target_league for update;
 if jsonb_array_length(items) not between 1 and 1000 then raise exception 'INVALID_ROWS'; end if;
 if target_division is not null and not exists(select 1 from public.divisions where id=target_division and league_id=target_league)
 then raise exception 'INVALID_DIVISION'; end if;
 for item in select value from jsonb_array_elements(items) loop
  if target_division is null then
   select id,division_id into entry,division from public.team_entries where league_id=target_league and id=(item->>'entry')::uuid;
  else
   division:=target_division;
   insert into public.teams(league_id,name) values(target_league,trim(item->>'team')) on conflict do nothing;
   select id into club from public.teams where league_id=target_league and lower(name)=lower(trim(item->>'team'));
   insert into public.team_entries(league_id,team_id,division_id) values(target_league,club,division) on conflict do nothing;
   select id into entry from public.team_entries where league_id=target_league and team_id=club and division_id=division;
  end if;
  if entry is null then raise exception 'INVALID_TEAM'; end if;
  mail:=nullif(lower(trim(item->>'email')),'');
  num:=(item->>'number')::int;
  member_name:=trim(item->>'name');
  if member_name is null or length(member_name) not between 2 and 100 then raise exception 'INVALID_NAME'; end if;
  if num is not null and exists(select 1 from public.roster_memberships r join public.players p on r.player_id=p.id
    where r.team_entry_id=entry and r.jersey_number=num and lower(p.display_name)<>lower(member_name)) then
   raise exception 'NUMBER_TAKEN';
  end if;
  select rm.id,rc.email into membership,old_mail from public.roster_memberships rm
   join public.players p on p.id=rm.player_id left join public.roster_contacts rc on rc.membership_id=rm.id
   where rm.team_entry_id=entry and rm.league_id=target_league and
    ((mail is not null and rc.email=mail) or
     (lower(p.display_name)=lower(member_name) and rm.jersey_number is not distinct from num
      and (num is not null or (mail is null and rc.email is null and rm.position=item->>'position'))))
   limit 1;
  if membership is not null then
   if exists(select 1 from public.roster_memberships rm join public.players p on rm.player_id=p.id
    where rm.id=membership and (lower(p.display_name)<>lower(member_name) or rm.jersey_number is distinct from num))
    then raise exception 'CONTACT_CONFLICT'; end if;
   if old_mail is not null and mail is not null and old_mail<>mail then raise exception 'CONTACT_CONFLICT'; end if;
   if mail is not null and old_mail is null then
    insert into public.roster_contacts values(membership,mail) on conflict (membership_id) do update set email=excluded.email;
   end if;
   continue;
  end if;
  -- Only a verified account can link memberships across leagues.
  select id into account from auth.users u where lower(u.email)=mail and (to_jsonb(u)->>'email_confirmed_at') is not null
   and (select l.sandbox from public.leagues l where l.id=target_league)
       = (coalesce(to_jsonb(u)->'raw_app_meta_data'->>'sandbox','false')='true');
  select id into person from public.players where owner_user_id=account;
  if person is null then
   insert into public.players(display_name,owner_user_id) values(member_name,account) returning id into person;
  end if;
  insert into public.league_players(league_id,player_id) values(target_league,person) on conflict do nothing;
  insert into public.roster_memberships(league_id,team_entry_id,player_id,jersey_number,position,status)
   values(target_league,entry,person,num,item->>'position',case when account is null then 'inactive' else 'active' end)
   on conflict(team_entry_id,player_id) do nothing returning id into membership;
  if membership is not null then
   insert into public.roster_contacts values(membership,mail);
   insert into public.roster_audit(league_id,team_entry_id,actor_id,new_record)
    select target_league,entry,auth.uid(),to_jsonb(r) from public.roster_memberships r where id=membership;
   saved:=saved+1;
  end if;
 end loop;
 return saved;
end; $$;
revoke all on function public.save_admin_roster from public,anon;
grant execute on function public.save_admin_roster to authenticated;

create function public.is_league_scheduler(lid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select public.is_league_commissioner(lid) or exists(
 select 1 from public.league_memberships where league_id=lid and user_id=auth.uid() and role='league_admin')
$$;

create or replace function public.save_scheduled_game(target_game uuid,target_league uuid,home_entry uuid,away_entry uuid,
 target_rink uuid,start_time timestamptz,duration_minutes integer,game_status text,expected_revision integer,change_reason text)
returns integer language plpgsql security definer set search_path='' as $$
declare previous public.games; saved public.games; home_team uuid; away_team uuid; home_div uuid; away_div uuid; finish timestamptz;
begin
 if auth.uid() is null or not public.is_league_scheduler(target_league) then raise exception using errcode='42501',message='Commissioner access required'; end if;
 -- Serialize schedule mutations per league so simultaneous conflict checks cannot both pass.
 perform 1 from public.leagues where id=target_league for update;
 select * into previous from public.games where id=target_game;
 if previous.id is not null and previous.league_id<>target_league then raise exception using errcode='42501',message='Game is not in this league'; end if;
 if expected_revision is null or expected_revision<0 or
 (previous.id is null and expected_revision<>0) or (previous.id is not null and previous.revision<>expected_revision)
 then raise exception using errcode='P0001',message='GAME_STALE'; end if;
 if previous.id is not null and (change_reason is null or length(trim(change_reason))<3 or length(change_reason)>500) then
 raise exception using errcode='22023',message='CHANGE_REASON_REQUIRED'; end if;
 if start_time is null or not isfinite(start_time) or duration_minutes is null or duration_minutes not between 15 and 360
 then raise exception using errcode='22023',message='INVALID_GAME_TIME'; end if;
 finish=start_time+make_interval(mins=>duration_minutes);
 select team_id,division_id into home_team,home_div from public.team_entries where id=home_entry and league_id=target_league;
 select team_id,division_id into away_team,away_div from public.team_entries where id=away_entry and league_id=target_league;
 if home_team is null or away_team is null or home_team=away_team or home_div<>away_div then
 raise exception using errcode='22023',message='INVALID_MATCHUP'; end if;
 if not exists(select 1 from public.rinks where id=target_rink and league_id=target_league) then
 raise exception using errcode='42501',message='Rink is not in this league'; end if;
 if game_status<>'cancelled' then
  if exists(select 1 from public.games where league_id=target_league and id<>target_game and status<>'cancelled'
   and starts_at<finish and ends_at>start_time and rink_id=target_rink) then
   raise exception using errcode='P0001',message='RINK_CONFLICT'; end if;
  if exists(select 1 from public.games g join public.team_entries h on h.id=g.home_entry_id join public.team_entries a on a.id=g.away_entry_id
   where g.league_id=target_league and g.id<>target_game and g.status<>'cancelled' and g.starts_at<finish and g.ends_at>start_time
   and (h.team_id in(home_team,away_team) or a.team_id in(home_team,away_team))) then
   raise exception using errcode='P0001',message='TEAM_CONFLICT'; end if;
 end if;
 if previous.id is null then
  insert into public.games(id,league_id,home_entry_id,away_entry_id,rink_id,starts_at,ends_at,status)
   values(target_game,target_league,home_entry,away_entry,target_rink,start_time,finish,game_status) returning * into saved;
 else
  update public.games set home_entry_id=home_entry,away_entry_id=away_entry,rink_id=target_rink,starts_at=start_time,
   ends_at=finish,status=game_status,revision=previous.revision+1 where id=target_game returning * into saved;
 end if;
 insert into public.schedule_audit(league_id,game_id,actor_id,reason,previous_record,new_record)
 values(target_league,target_game,auth.uid(),case when previous.id is null then 'Initial fixture' else trim(change_reason) end,
 case when previous.id is null then null else to_jsonb(previous) end,to_jsonb(saved));
 return saved.revision;
end; $$;

create function public.import_admin_games(target_league uuid, items jsonb)
returns int language plpgsql security definer set search_path='' as $$
declare item jsonb; saved int:=0; gid uuid; home uuid; away uuid; pad uuid; start_at timestamptz; mins int; stage text;
begin
 if auth.uid() is null or not public.is_league_scheduler(target_league) then
  raise exception using errcode='42501',message='ACCESS_REQUIRED';
 end if;
 perform 1 from public.leagues where id=target_league for update;
 if jsonb_array_length(items) not between 1 and 1000 then raise exception 'INVALID_ROWS'; end if;
 for item in select value from jsonb_array_elements(items) loop
  home:=(item->>'homeEntryId')::uuid; away:=(item->>'awayEntryId')::uuid; pad:=(item->>'rinkId')::uuid;
  start_at:=(item->>'startsAt')::timestamptz; mins:=(item->>'duration')::int;
  stage:=coalesce(item->>'stage','regular');
  if exists(select 1 from public.games where league_id=target_league and home_entry_id=home and away_entry_id=away
   and rink_id=pad and starts_at=start_at and ends_at=start_at+make_interval(mins=>mins)
   and competition_stage=stage and status<>'cancelled') then continue; end if;
  gid:=gen_random_uuid();
  perform public.save_scheduled_game(gid,target_league,home,away,pad,start_at,mins,item->>'status',0,'Initial fixture');
  update public.games set competition_stage=stage where id=gid;
  saved:=saved+1;
 end loop;
 return saved;
end; $$;
revoke all on function public.import_admin_games from public,anon;
grant execute on function public.import_admin_games to authenticated;

create function public.simulate_waiver(lid uuid, season uuid, registration uuid)
returns void language plpgsql security definer set search_path='' as $$
declare reg public.player_registrations;
begin
 if auth.uid() is null or not public.is_league_commissioner(lid) or not exists(select 1 from public.leagues where id=lid and sandbox)
 then raise exception using errcode='42501',message='TEST_ONLY'; end if;
 select * into strict reg from public.player_registrations where id=registration and league_id=lid and season_id=season for update;
 if not exists(select 1 from public.league_announcements where league_id=lid and season_id=season
  and title='__GHL_WAIVER_SIGNED__' and message::jsonb->>'registrationId'=registration::text) then
   insert into public.league_announcements(league_id,season_id,author_id,title,message,expires_at)
   values(lid,season,auth.uid(),'__GHL_WAIVER_SIGNED__',jsonb_build_object('registrationId',registration,
    'playerId',reg.player_id,'userId',reg.user_id,'signedAt',now(),'source','sandbox')::text,'2000-01-01');
 end if;
end; $$;
revoke all on function public.simulate_waiver from public,anon;
grant execute on function public.simulate_waiver to authenticated;

create table public.league_receipts(
 id uuid primary key default gen_random_uuid(), league_id uuid not null, team_entry_id uuid not null,
 player_id uuid, cents integer not null check(cents<>0), method text not null, reference text not null check(length(trim(reference)) between 1 and 120),
 actor_id uuid not null references auth.users(id), recorded_at timestamptz not null default now(),
 reversal_of uuid unique references public.league_receipts(id),
 foreign key(team_entry_id,league_id) references public.team_entries(id,league_id),
 foreign key(player_id,league_id) references public.league_players(player_id,league_id),
 unique(league_id,method,reference)
);
alter table public.league_receipts enable row level security;
grant select on public.league_receipts to service_role;

create function public.record_league_receipt(lid uuid, entry uuid, player uuid, amount integer, channel text, ref text,
 reverse_id uuid default null) returns uuid language plpgsql security definer set search_path='' as $$
declare prev public.league_receipts; receipt uuid;
begin
 if auth.uid() is null or not (public.is_league_commissioner(lid) or exists(
  select 1 from public.league_memberships where user_id=auth.uid() and league_id=lid and role in ('finance','finance_manager'))) then
  raise exception using errcode='42501',message='ACCESS_REQUIRED';
 end if;
 perform 1 from public.leagues where id=lid for update;
 if player is not null and not exists(select 1 from public.roster_memberships where player_id=player and team_entry_id=entry and league_id=lid)
 then raise exception 'INVALID_TEAM'; end if;
 if reverse_id is not null then
  select * into strict prev from public.league_receipts where id=reverse_id and league_id=lid and team_entry_id=entry
   and player_id is not distinct from player and cents>0;
  amount:=-prev.cents; ref:=prev.id::text; channel:='Reversal';
 elsif amount<=0 or channel not in ('Cash','Cheque','Interac','Sandbox checkout') then raise exception 'INVALID_PAYMENT';
 elsif channel='Sandbox checkout' and not exists(select 1 from public.leagues where id=lid and sandbox)
 then raise exception 'TEST_ONLY'; end if;
 insert into public.league_receipts(league_id,team_entry_id,player_id,cents,method,reference,actor_id,reversal_of)
 values(lid,entry,player,amount,channel,trim(ref),auth.uid(),reverse_id)
 on conflict do nothing returning id into receipt;
 if receipt is null then
  select id into receipt from public.league_receipts where league_id=lid and team_entry_id=entry
   and player_id is not distinct from player and cents=amount and method=channel and reference=trim(ref);
  if receipt is null then raise exception 'REFERENCE_CONFLICT'; end if;
 end if;
 return receipt;
end; $$;
revoke all on function public.record_league_receipt from public,anon;
grant execute on function public.record_league_receipt to authenticated;

create or replace function public.get_network_executive_kpis(target_org_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  total_leagues bigint;
  total_seasons bigint;
  total_teams bigint;
  total_players bigint;
  total_games bigint;
  completed_games bigint;
  completion_pct numeric(5,2);
  leagues_list jsonb;
begin
  if auth.uid() is null then
    raise exception using errcode='42501', message='Authentication required';
  end if;

  perform 1 from public.network_organizations
  where id = target_org_id and owner_user_id = auth.uid();
  if not found then
    raise exception using errcode='42501', message='Network ownership required';
  end if;

  with network_leagues as (
    select nol.league_id, l.name as league_name
    from public.network_organization_leagues nol
    join public.leagues l on l.id = nol.league_id
    where nol.organization_id = target_org_id and exists (select 1 from public.leagues live where live.id=nol.league_id and not live.sandbox)
  )
  select
    count(*),
    coalesce(
      jsonb_agg(
        jsonb_build_object(
          'league_id', nl.league_id,
          'league_name', nl.league_name,
          'team_count', (select count(*) from public.team_entries te where te.league_id = nl.league_id),
          'player_count', (select count(*) from public.league_players lp where lp.league_id = nl.league_id),
          'game_count', (select count(*) from public.games g where g.league_id = nl.league_id)
        )
      ),
      '[]'::jsonb
    )
  into total_leagues, leagues_list
  from network_leagues nl;

  select count(*) into total_seasons
  from public.seasons s
  join public.network_organization_leagues nol on nol.league_id = s.league_id
  where nol.organization_id = target_org_id and exists (select 1 from public.leagues live where live.id=nol.league_id and not live.sandbox);

  select count(*) into total_teams
  from public.team_entries te
  join public.network_organization_leagues nol on nol.league_id = te.league_id
  where nol.organization_id = target_org_id and exists (select 1 from public.leagues live where live.id=nol.league_id and not live.sandbox);

  select count(distinct lp.player_id) into total_players
  from public.league_players lp
  join public.network_organization_leagues nol on nol.league_id = lp.league_id
  where nol.organization_id = target_org_id and exists (select 1 from public.leagues live where live.id=nol.league_id and not live.sandbox);

  select
    count(*),
    count(*) filter (where gr.status = 'approved')
  into total_games, completed_games
  from public.games g
  join public.network_organization_leagues nol on nol.league_id = g.league_id
  left join public.game_results gr on gr.game_id = g.id
  where nol.organization_id = target_org_id and exists (select 1 from public.leagues live where live.id=nol.league_id and not live.sandbox);

  if total_games > 0 then
    completion_pct := round(((completed_games::numeric / total_games::numeric) * 100.0), 2);
  else
    completion_pct := 0.00;
  end if;

  return jsonb_build_object(
    'organization_id', target_org_id,
    'total_leagues', total_leagues,
    'total_seasons', total_seasons,
    'total_teams', total_teams,
    'total_unique_players', total_players,
    'total_games', total_games,
    'completed_games', completed_games,
    'game_completion_pct', completion_pct,
    'leagues', leagues_list
  );
end;
$$;

create or replace function public.get_public_league_overview(target_league uuid default null)
returns table(
  league_id uuid,
  league_name text,
  seasons jsonb,
  divisions jsonb,
  teams jsonb
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  resolved_league uuid;
  resolved_name text;
begin
  if target_league is not null then
    select id, name into resolved_league, resolved_name from public.leagues where id = target_league;
  else
    select id, name into resolved_league, resolved_name from public.leagues where not sandbox
    order by case
      when id = '60000000-0000-4000-8000-000000000001'::uuid then 0
      when id = '00000000-0000-4000-8000-000000000001'::uuid then 1
      else 2 end, name
    limit 1;
  end if;

  if resolved_league is null then
    return;
  end if;

  return query
  with s_data as (
    select coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name) order by s.name), '[]'::jsonb) as seasons
    from public.seasons s
    where s.league_id = resolved_league
  ),
  d_data as (
    select coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name, 'season_id', d.season_id) order by d.name), '[]'::jsonb) as divisions
    from public.divisions d
    where d.league_id = resolved_league
  ),
  t_data as (
    select coalesce(jsonb_agg(jsonb_build_object(
      'id', t.id,
      'name', t.name,
      'entry_id', e.id,
      'division_id', e.division_id,
      'division_name', d.name,
      'season_name', s.name
    ) order by t.name), '[]'::jsonb) as teams
    from public.team_entries e
    join public.teams t on t.id = e.team_id and t.league_id = e.league_id
    join public.divisions d on d.id = e.division_id and d.league_id = e.league_id
    join public.seasons s on s.id = d.season_id and s.league_id = d.league_id
    where e.league_id = resolved_league
  )
  select
    resolved_league as league_id,
    resolved_name as league_name,
    s_data.seasons,
    d_data.divisions,
    t_data.teams
  from s_data, d_data, t_data;
end;
$$;

commit;
