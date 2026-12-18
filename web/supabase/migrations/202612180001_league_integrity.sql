begin;

-- Public suspension totals never include an incident report or an appeal statement.
drop policy disciplinary_incidents_read on public.disciplinary_incidents;
revoke all on public.disciplinary_incidents from anon;
revoke insert,update,delete on public.disciplinary_incidents from authenticated;
create policy discipline_staff_read on public.disciplinary_incidents for select to authenticated
 using (public.is_league_commissioner(league_id));

create or replace function public.list_league_discipline(target_league uuid)
returns table(
  incident_id uuid,
  league_id uuid,
  season_id uuid,
  game_id uuid,
  player_id uuid,
  player_name text,
  jersey_number integer,
  team_entry_id uuid,
  team_name text,
  infraction text,
  penalty_minutes integer,
  games_suspended integer,
  games_served integer,
  games_remaining integer,
  status text,
  incident_date date,
  notes text,
  appeal_notes text,
  appeal_status text,
  created_at timestamptz
)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  return query
  select
    di.id as incident_id,
    di.league_id,
    di.season_id,
    di.game_id,
    di.player_id,
    p.display_name as player_name,
    rm.jersey_number,
    di.team_entry_id,
    t.name as team_name,
    di.infraction,
    di.penalty_minutes,
    di.games_suspended,
    di.games_served,
    greatest(0, di.games_suspended - di.games_served) as games_remaining,
    di.status,
    di.incident_date,
    case when public.is_league_commissioner(di.league_id) then di.notes end,
    case when public.is_league_commissioner(di.league_id) or p.owner_user_id=auth.uid()
      then di.appeal_notes end,
    di.appeal_status,
    di.created_at
  from public.disciplinary_incidents di
  join public.players p on p.id = di.player_id
  join public.team_entries te on te.id = di.team_entry_id
  join public.teams t on t.id = te.team_id
  left join public.roster_memberships rm on rm.player_id = di.player_id and rm.team_entry_id = di.team_entry_id and rm.status = 'active'
  where di.league_id = target_league
  order by di.created_at desc;
end;
$$;


-- Check live, server-issued team grants on every write. A league-wide captain
-- membership alone cannot identify the team after a transfer.
create function public.can_manage_team_entry(target_entry uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(
  select 1 from public.team_entries e where e.id=target_entry and (
    public.is_league_commissioner(e.league_id) or exists(
     select 1 from auth.users u
     cross join lateral jsonb_array_elements(to_jsonb(u)->'raw_app_meta_data'->'grants') grant_row
     where u.id=auth.uid() and grant_row->>'role'='Team Manager'
      and grant_row->>'leagueId'=e.league_id::text and grant_row->>'teamEntryId'=e.id::text
      and (nullif(grant_row->>'expiresAt','') is null or (grant_row->>'expiresAt')::timestamptz>now())
    )
  )
 )
$$;
revoke all on function public.can_manage_team_entry from public,anon;
grant execute on function public.can_manage_team_entry to authenticated;
drop policy game_lineups_manage_authorized on public.game_lineups;
revoke insert,update,delete,truncate,references,trigger on public.game_lineups from anon,authenticated;
revoke insert,update,delete on public.game_attendance from anon,authenticated;

-- One service credit per approved game. Reopening undoes the credit and
-- reapproval can restore it, including after a weather postponement.
create table public.suspension_service (
 incident_id uuid references public.disciplinary_incidents(id) on delete cascade,
 game_id uuid references public.games(id),
 primary key(incident_id,game_id)
);
alter table public.suspension_service enable row level security;
revoke all on public.suspension_service from public,anon,authenticated;

create function public.sync_suspension_service() returns trigger
language plpgsql security definer set search_path='' as $$
declare fixture public.games; incident uuid;
begin
 if new.status='approved' and (tg_op='INSERT' or old.status<>'approved') then
  select * into fixture from public.games where id=new.game_id;
  if fixture.status<>'scheduled' then return new; end if;
  for incident in
   select d.id from public.disciplinary_incidents d
    join public.team_entries e on e.id=d.team_entry_id and e.league_id=d.league_id
    join public.divisions div on div.id=e.division_id and div.season_id=d.season_id
    left join public.games source on source.id=d.game_id
   where d.league_id=new.league_id and d.team_entry_id in (new.home_entry_id,new.away_entry_id)
    and d.status in ('active','appealed') and d.games_served<d.games_suspended
    and not exists (select 1 from public.game_appearances a where a.game_id=new.game_id and a.player_id=d.player_id)
    and d.game_id is distinct from new.game_id
    and fixture.starts_at>coalesce(source.starts_at,d.created_at)
   order by d.id for update of d
  loop
   insert into public.suspension_service values(incident,new.game_id) on conflict do nothing;
   if found then
    update public.disciplinary_incidents set games_served=games_served+1,
     status=case when games_served+1>=games_suspended then 'served' else status end,updated_at=now()
    where id=incident;
   end if;
  end loop;
 elsif tg_op='UPDATE' and old.status='approved' and new.status<>'approved' then
  with removed as (delete from public.suspension_service where game_id=new.game_id returning incident_id)
  update public.disciplinary_incidents d set games_served=greatest(0,games_served-1),
   status=case when status='served' and games_served-1<games_suspended then
     case when appeal_status='pending' then 'appealed' else 'active' end else status end,updated_at=now()
  where d.id in (select incident_id from removed);
 end if;
 return new;
end; $$;
revoke all on function public.sync_suspension_service from public,anon,authenticated;
create trigger game_suspension_service after insert or update of status on public.game_results
 for each row execute function public.sync_suspension_service();

-- A verified appearance is separate from a roster place, a lineup or an RSVP.
create table public.game_appearances (
 game_id uuid not null references public.games(id),
 team_entry_id uuid not null references public.team_entries(id),
 player_id uuid not null references public.players(id),
 verified_by uuid not null references auth.users(id),
 verified_at timestamptz not null default now(),
 primary key(game_id,player_id)
);
alter table public.game_appearances enable row level security;
revoke all on public.game_appearances from public,anon,authenticated;
grant select on public.game_appearances to authenticated;
create policy appearances_read on public.game_appearances for select to authenticated using (
 exists(select 1 from public.games g where g.id=game_id and public.is_league_commissioner(g.league_id))
 or exists(select 1 from public.game_officials o where o.game_id=game_appearances.game_id and o.user_id=auth.uid())
);

create function public.game_player_block(target_game uuid,target_entry uuid,target_player uuid)
returns text language plpgsql stable security definer set search_path='' as $$
declare fixture public.games; season uuid; settings public.season_settings; cfg jsonb;
 individual boolean; fee bigint; received bigint; prior bigint:=0;
begin
 select * into strict fixture from public.games where id=target_game;
 if target_entry not in(fixture.home_entry_id,fixture.away_entry_id) then return 'INVALID_GAME_TEAM'; end if;
 select d.season_id into season from public.divisions d join public.team_entries e on e.division_id=d.id
  where e.id=target_entry and e.league_id=fixture.league_id;
 if exists(select 1 from public.suspension_service svc join public.disciplinary_incidents di on di.id=svc.incident_id
   where svc.game_id=target_game and di.player_id=target_player and di.status<>'revoked') then return 'SUSPENDED'; end if;
 if exists(select 1 from public.disciplinary_incidents di left join public.games src on src.id=di.game_id
    where di.league_id=fixture.league_id and di.season_id=season and di.player_id=target_player
    and di.team_entry_id=target_entry and di.game_id is distinct from target_game
    and di.status in ('active','appealed') and di.games_served<di.games_suspended
    and fixture.starts_at>coalesce(src.starts_at,di.created_at))
 then return 'SUSPENDED'; end if;
 if fixture.competition_stage<>'playoffs' then return null; end if;
 if (select count(*) from public.game_appearances a
   join public.games g on g.id=a.game_id and g.competition_stage='regular'
   join public.game_results r on r.game_id=g.id and r.status='approved'
   where a.team_entry_id=target_entry and a.player_id=target_player and g.starts_at<fixture.starts_at)<3
 then return 'THREE_APPEARANCES_REQUIRED'; end if;
 if not exists(select 1 from public.check_player_eligibility(season,target_entry,target_player) c where c.eligible)
 then return 'REGISTRATION_OR_WAIVER_REQUIRED'; end if;
 select * into strict settings from public.season_settings where season_id=season;
 select message::jsonb into cfg from public.league_announcements
  where league_id=fixture.league_id and team_entry_id=target_entry and title='__TEAM_BILLING_CONFIG__'
  order by created_at desc limit 1;
 individual:=coalesce(cfg->>'paymentMethod'='players',settings.billing_model='player');
 if individual then
  fee:=coalesce((cfg->>'playerFeeCents')::bigint,settings.player_fee_cents);
  select (message::jsonb->>'paidCents')::bigint into prior from public.league_announcements
   where league_id=fixture.league_id and title='__PLAYER_BILLING_META__'
   and team_entry_id=target_entry and message::jsonb->>'playerId'=target_player::text order by created_at desc limit 1;
 else
  fee:=coalesce((cfg->>'teamFeeCents')::bigint,settings.team_fee_cents);
  prior:=(cfg->>'paidCents')::bigint;
 end if;
 select coalesce(sum(cents),0) into received from public.league_receipts
  where league_id=fixture.league_id and team_entry_id=target_entry
  and player_id is not distinct from case when individual then target_player else null end;
 if received+coalesce(prior,0)<fee then return 'FEES_OUTSTANDING'; end if;
 return null;
end; $$;
revoke all on function public.game_player_block from public,anon,authenticated;

create function public.verify_game_appearance(target_game uuid,target_entry uuid,target_player uuid)
returns void language plpgsql security definer set search_path='' as $$
declare fixture public.games; blocked text; commissioner boolean;
begin
 select * into strict fixture from public.games where id=target_game for update;
 commissioner:=public.is_league_commissioner(fixture.league_id);
 if auth.uid() is null or not (commissioner or exists(
   select 1 from public.game_officials o where game_id=target_game and user_id=auth.uid() and role='timekeeper'))
 then raise exception using errcode='42501',message='ACCESS_REQUIRED'; end if;
 if fixture.status<>'scheduled' or (not commissioner and exists(select 1 from public.game_results where game_id=target_game and status<>'correction'))
 then raise exception 'GAME_NOT_EDITABLE'; end if;
 if not exists(select 1 from public.roster_memberships r where r.team_entry_id=target_entry
    and r.player_id=target_player and r.status='active') then raise exception 'PLAYER_NOT_ACTIVE_ON_TEAM'; end if;
 if not exists(
    select 1 from public.team_entries e join public.divisions d on d.id=e.division_id
    cross join lateral public.check_player_eligibility(d.season_id,e.id,target_player) c
    where e.id=target_entry and c.eligible
 ) then raise exception 'REGISTRATION_OR_WAIVER_REQUIRED'; end if;
 blocked:=public.game_player_block(target_game,target_entry,target_player);
 if blocked is not null then raise exception using errcode='22023',message=blocked; end if;
 insert into public.game_appearances(game_id,team_entry_id,player_id,verified_by)
 values(target_game,target_entry,target_player,auth.uid()) on conflict do nothing;
end; $$;
revoke all on function public.verify_game_appearance from public,anon;
grant execute on function public.verify_game_appearance to authenticated;

create function public.check_game_players() returns trigger
language plpgsql security definer set search_path='' as $$
declare person uuid; players uuid[]; blocked text;
begin
 if tg_table_name='game_events' then
   players:=array_remove(array[new.player_id,new.assist_one_id,new.assist_two_id],null);
 elsif tg_table_name='game_goalie_stints' then
   if new.is_empty_net then return new; end if;
   players:=array[new.player_id];
 else
   if new.line_assignment='SCRATCH' then return new; end if;
   players:=array[new.player_id];
 end if;
 foreach person in array players loop
  blocked:=public.game_player_block(new.game_id,new.team_entry_id,person);
  if blocked is not null then raise exception using errcode='22023',message=blocked; end if;
 end loop;
 return new;
end; $$;
revoke all on function public.check_game_players from public,anon,authenticated;
create trigger check_game_players before insert on public.game_events for each row execute function public.check_game_players();
create trigger check_lineup_players before insert or update on public.game_lineups for each row execute function public.check_game_players();
create trigger check_goalies before insert or update on public.game_goalie_stints for each row execute function public.check_game_players();

create or replace function public.save_game_lineup(
  target_game uuid,
  target_entry uuid,
  assignments jsonb
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_league_id uuid;
  v_game_status text;
  v_item jsonb;
  v_player_id uuid;
  v_line_slot text;
  v_jersey integer;
  v_caller uuid := auth.uid();
  v_count integer := 0;
begin
  select g.league_id, g.status into v_league_id, v_game_status
  from public.games g
  where g.id = target_game
    and (g.home_entry_id = target_entry or g.away_entry_id = target_entry);

  if not found then
    raise exception 'Game % not found or entry % is not a participant', target_game, target_entry;
  end if;

  if v_game_status = 'cancelled' then
    raise exception 'Cannot modify lineup for a cancelled game';
  end if;

  if not public.can_manage_team_entry(target_entry) then
    raise exception using errcode='42501',message='TEAM_ACCESS_REQUIRED';
  end if;
  if exists(select 1 from public.game_results where game_id=target_game and status<>'correction')
  then raise exception 'GAME_RESULT_LOCKED'; end if;

  -- Clear reassigned slots together before the unique slot check runs.
  update public.game_lineups set line_assignment='SCRATCH'
   where game_id=target_game and team_entry_id=target_entry
    and player_id in (select (item->>'player_id')::uuid from jsonb_array_elements(assignments) item
                     where item->>'line_assignment' is not null);
  for v_item in select * from jsonb_array_elements(assignments)
  loop
    v_player_id := (v_item->>'player_id')::uuid;
    v_line_slot := v_item->>'line_assignment';
    v_jersey := (v_item->>'jersey_number')::integer;

    if v_player_id is null or v_line_slot is null then
      continue;
    end if;

    -- Validate player is on team roster or approved spare
    if not exists (
      select 1 from public.roster_memberships rm
      where rm.team_entry_id = target_entry and rm.player_id = v_player_id
    ) then
      begin
        if not exists (
          select 1 from public.spare_callups sc
          where sc.game_id = target_game and sc.team_entry_id = target_entry
            and sc.player_id = v_player_id and sc.status = 'accepted'
        ) then
          raise exception 'Player % is not registered on roster for entry %', v_player_id, target_entry;
        end if;
      exception when undefined_table then
        raise exception 'Player % is not registered on roster for entry %', v_player_id, target_entry;
      end;
    end if;

    insert into public.game_lineups (
      league_id,
      game_id,
      team_entry_id,
      player_id,
      line_assignment,
      jersey_number,
      submitted_by,
      updated_at
    )
    values (
      v_league_id,
      target_game,
      target_entry,
      v_player_id,
      v_line_slot,
      v_jersey,
      v_caller,
      now()
    )
    on conflict (game_id, team_entry_id, player_id)
    do update set
      line_assignment = excluded.line_assignment,
      jersey_number = coalesce(excluded.jersey_number, public.game_lineups.jersey_number),
      submitted_by = excluded.submitted_by,
      updated_at = now();

    v_count := v_count + 1;
  end loop;

  return v_count;
end;
$$;

create or replace function public.save_game_rsvp(
  target_game uuid,
  target_player uuid,
  rsvp_status text,
  rsvp_note text default ''
)
returns public.game_attendance
language plpgsql
security definer
set search_path=''
as $$
declare
  game_rec public.games;
  roster_rec public.roster_memberships;
  saved public.game_attendance;
  clean_note text;
begin
  if auth.uid() is null then
    raise exception using errcode='42501', message='Authentication required';
  end if;

  select * into game_rec from public.games where id = target_game;
  if game_rec.id is null then
    raise exception using errcode='P0002', message='GAME_NOT_FOUND';
  end if;

  if game_rec.status not in ('draft', 'scheduled') then
    raise exception using errcode='22023', message='Cannot update RSVP for completed or cancelled games';
  end if;

  -- Validate player is on active roster of one of the competing teams
  select * into roster_rec from public.roster_memberships
  where player_id = target_player
    and league_id = game_rec.league_id
    and team_entry_id in (game_rec.home_entry_id, game_rec.away_entry_id)
    and status = 'active';

  if roster_rec.id is null then
    raise exception using errcode='42501', message='Player is not on an active roster for this game';
  end if;

  -- Verify permissions: commissioner, or player owned by auth.uid(), or captain
  if not public.is_league_commissioner(game_rec.league_id)
    and not exists (
      select 1 from public.players p
      where p.id = target_player and p.owner_user_id = auth.uid()
    )
    and not public.can_manage_team_entry(roster_rec.team_entry_id) then
    raise exception using errcode='42501', message='Permission denied to update RSVP for this player';
  end if;

  if rsvp_status not in ('attending', 'out', 'tentative') then
    raise exception using errcode='22023', message='Invalid RSVP status';
  end if;

  clean_note := coalesce(substring(trim(rsvp_note) from 1 for 150), '');

  insert into public.game_attendance (
    league_id,
    game_id,
    team_entry_id,
    player_id,
    status,
    note,
    updated_by,
    updated_at
  )
  values (
    game_rec.league_id,
    target_game,
    roster_rec.team_entry_id,
    target_player,
    rsvp_status,
    clean_note,
    auth.uid(),
    now()
  )
  on conflict (game_id, player_id)
  do update set
    status = excluded.status,
    note = excluded.note,
    updated_by = excluded.updated_by,
    updated_at = excluded.updated_at
  returning * into saved;

  return saved;
end;
$$;

create or replace function public.list_game_score_roster(target_game uuid)
returns table(
  team_entry_id uuid,player_id uuid,display_name text,"position" text,jersey_number integer,
  eligible boolean,eligibility_reason text,override_reason text
)
language plpgsql security definer set search_path='' as $$
declare fixture public.games; target_season uuid;
begin
  select * into fixture from public.games where id=target_game;
  if auth.uid() is null or fixture.id is null or fixture.status<>'scheduled'
    or (not public.is_league_commissioner(fixture.league_id) and not exists(
      select 1 from public.game_officials o where o.game_id=fixture.id and o.user_id=auth.uid()
    )) then
    raise exception using errcode='42501',message='Assigned game official access required';
  end if;
  select d.season_id into target_season from public.team_entries e
  join public.divisions d on d.id=e.division_id and d.league_id=e.league_id
  where e.id=fixture.home_entry_id and e.league_id=fixture.league_id;
  return query
  select r.team_entry_id,r.player_id,p.display_name,r.position,r.jersey_number,
    (checked.eligible or active_override.id is not null) and gate.blocked is null,
    case when gate.blocked is not null then replace(lower(gate.blocked),'_',' ')
         when active_override.id is not null then 'Commissioner eligibility override is active.'
      else checked.reason end,
    active_override.reason
  from public.roster_memberships r
  join public.players p on p.id=r.player_id
  cross join lateral public.check_player_eligibility(target_season,r.team_entry_id,r.player_id) checked
  cross join lateral (select public.game_player_block(target_game,r.team_entry_id,r.player_id) blocked) gate
  left join public.player_eligibility_overrides active_override
    on active_override.roster_membership_id=r.id and active_override.league_id=fixture.league_id
      and active_override.season_id=target_season and active_override.revoked_at is null
  where r.league_id=fixture.league_id and r.status='active'
    and r.team_entry_id in(fixture.home_entry_id,fixture.away_entry_id)
  order by r.team_entry_id,r.position,p.display_name;
end;
$$;


-- Store both attempts per round on the reviewed sheet. A shootout win awards
-- one team goal without inserting an individual goal or a goalie goal against.
alter table public.game_results add column shootout_home text, add column shootout_away text;

create or replace function public.submit_result_sheet(target_game uuid,result_decision text,change_reason text,home_attempts text,away_attempts text)
returns integer language plpgsql security definer set search_path='' as $$
declare
 fixture public.games;
 existing public.game_results;
 saved public.game_results;
 target_season uuid;
 v_home_score integer;
 v_away_score integer;
 v_home_penalties integer;
 v_away_penalties integer;
 home_made integer:=0;
 away_made integer:=0;
 action_name text;
 reason_value text;
begin
 select * into fixture from public.games where id=target_game for update;
 if auth.uid() is null or fixture.id is null or fixture.status<>'scheduled'
  or (not public.is_league_commissioner(fixture.league_id) and not exists(
   select 1 from public.game_officials o where o.game_id=fixture.id and o.user_id=auth.uid() and o.role='timekeeper'
  )) then
  raise exception using errcode='42501',message='Assigned timekeeper access required';
 end if;
 select * into existing from public.game_results where game_id=fixture.id for update;
 if existing.game_id is not null and existing.status<>'correction' then
  raise exception using errcode='P0001',message='RESULT_NOT_READY_FOR_SUBMISSION';
 end if;
 if result_decision is null or result_decision not in ('regulation','overtime','shootout','tie') then
  raise exception using errcode='22023',message='INVALID_RESULT_DECISION';
 end if;
 if existing.game_id is not null and (change_reason is null or length(trim(change_reason)) not between 3 and 500) then
  raise exception using errcode='22023',message='CORRECTION_REASON_REQUIRED';
 end if;
 reason_value=coalesce(nullif(trim(change_reason),''),'Final score submitted for review');

 select count(*) filter(where e.team_entry_id=fixture.home_entry_id and e.event_kind='goal'),
  count(*) filter(where e.team_entry_id=fixture.away_entry_id and e.event_kind='goal'),
  coalesce(sum(e.penalty_minutes) filter(where e.team_entry_id=fixture.home_entry_id and e.event_kind='penalty'),0),
  coalesce(sum(e.penalty_minutes) filter(where e.team_entry_id=fixture.away_entry_id and e.event_kind='penalty'),0)
 into v_home_score,v_away_score,v_home_penalties,v_away_penalties
 from public.game_events e
 where e.game_id=fixture.id and not exists(select 1 from public.game_event_voids v where v.event_id=e.id);
 if result_decision='shootout' then
  if v_home_score<>v_away_score or home_attempts is null or away_attempts is null
    or home_attempts !~ '^[01]{3,}$' or away_attempts !~ '^[01]{3,}$'
    or length(home_attempts)<>length(away_attempts)
  then raise exception using errcode='22023',message='INVALID_SHOOTOUT'; end if;
  for i in 1..length(home_attempts) loop
   if i>3 and home_made<>away_made then raise exception using errcode='22023',message='INVALID_SHOOTOUT'; end if;
   home_made:=home_made+substr(home_attempts,i,1)::integer;
   away_made:=away_made+substr(away_attempts,i,1)::integer;
  end loop;
  if home_made=away_made then raise exception using errcode='22023',message='SHOOTOUT_UNDECIDED'; end if;
  if home_made>away_made then v_home_score:=v_home_score+1;
  else v_away_score:=v_away_score+1; end if;
 end if;
 if (result_decision='tie' and v_home_score<>v_away_score)
  or (result_decision<>'tie' and v_home_score=v_away_score) then
  raise exception using errcode='22023',message='RESULT_DECISION_SCORE_MISMATCH';
 end if;

 if existing.game_id is null then
  insert into public.game_results(game_id,league_id,home_entry_id,away_entry_id,home_score,away_score,
   home_penalty_minutes,away_penalty_minutes,decision,status,submitted_by,correction_reason,shootout_home,shootout_away)
  values(fixture.id,fixture.league_id,fixture.home_entry_id,fixture.away_entry_id,v_home_score,v_away_score,
   v_home_penalties,v_away_penalties,result_decision,'pending',auth.uid(),null,home_attempts,away_attempts)
  returning * into saved;
  action_name='submitted';
 else
  update public.game_results set home_score=v_home_score,away_score=v_away_score,
   home_penalty_minutes=v_home_penalties,away_penalty_minutes=v_away_penalties,decision=result_decision,
   shootout_home=home_attempts,shootout_away=away_attempts,status='pending',revision=revision+1,submitted_by=auth.uid(),submitted_at=now(),
   reviewed_by=null,reviewed_at=null,correction_reason=reason_value
  where game_id=fixture.id returning * into saved;
  action_name='resubmitted';
 end if;
 insert into public.game_result_audit(league_id,game_id,actor_id,action,reason,previous_result,new_result)
 values(fixture.league_id,fixture.id,auth.uid(),action_name,reason_value,
  case when existing.game_id is null then null else to_jsonb(existing) end,to_jsonb(saved));
 return saved.revision;
end; $$;


revoke all on function public.submit_result_sheet from public,anon,authenticated;
create or replace function public.submit_game_result(target_game uuid,result_decision text,change_reason text default null)
returns integer language sql security definer set search_path='' as $$
 select public.submit_result_sheet(target_game,result_decision,change_reason,null,null)
$$;
create function public.submit_shootout_result(target_game uuid,home_attempts text,away_attempts text,change_reason text default null)
returns integer language sql security definer set search_path='' as $$
 select public.submit_result_sheet(target_game,'shootout',change_reason,home_attempts,away_attempts)
$$;
revoke all on function public.submit_shootout_result from public,anon;
grant execute on function public.submit_shootout_result to authenticated;

create or replace function public.get_public_live_game(target_game uuid)
returns table(
  game_id uuid,
  league_id uuid,
  league_name text,
  season_name text,
  division_name text,
  home_team_name text,
  away_team_name text,
  venue_name text,
  rink_name text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  home_score integer,
  away_score integer,
  events jsonb
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  g_rec record;
  v_home_score integer := 0;
  v_away_score integer := 0;
  ev_json jsonb;
begin
  select
    g.id, g.league_id, l.name as league_name, s.name as season_name, d.name as division_name,
    ht.name as home_team_name, at.name as away_team_name,
    v.name as venue_name, r.name as rink_name, g.starts_at, g.ends_at,
    case when gr.status='approved' then 'final'
         when gr.status='pending' then 'pending'
         when g.status='scheduled' and g.started_at is not null then 'in_progress'
         else g.status end as status,
    gr.home_score, gr.away_score, g.home_entry_id, g.away_entry_id
  into g_rec
  from public.games g
  join public.leagues l on l.id = g.league_id
  join public.team_entries he on he.id = g.home_entry_id and he.league_id = g.league_id
  join public.teams ht on ht.id = he.team_id and ht.league_id = he.league_id
  join public.divisions d on d.id = he.division_id and d.league_id = he.league_id
  join public.seasons s on s.id = d.season_id and s.league_id = d.league_id
  join public.team_entries ae on ae.id = g.away_entry_id and ae.league_id = g.league_id
  join public.teams at on at.id = ae.team_id and at.league_id = ae.league_id
  left join public.rinks r on r.id = g.rink_id and r.league_id = g.league_id
  left join public.venues v on v.id = r.venue_id and v.league_id = r.league_id
  left join public.game_results gr on gr.game_id = g.id and gr.league_id = g.league_id
  where g.id = target_game and g.status <> 'draft';

  if g_rec.id is null then
    return;
  end if;

  select
    coalesce(count(*) filter (where ge.team_entry_id = g_rec.home_entry_id and ge.event_kind = 'goal'), 0)::integer,
    coalesce(count(*) filter (where ge.team_entry_id = g_rec.away_entry_id and ge.event_kind = 'goal'), 0)::integer
  into v_home_score, v_away_score
  from public.game_events ge
  where ge.game_id = target_game
    and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', ge.id,
    'period', ge.period,
    'clock_seconds_remaining', ge.clock_seconds_remaining,
    'event_kind', ge.event_kind,
    'team_entry_id', ge.team_entry_id,
    'team_name', case when ge.team_entry_id = g_rec.home_entry_id then g_rec.home_team_name else g_rec.away_team_name end,
    'player_name', coalesce(pl.display_name, 'Player'),
    'jersey_number', coalesce(rm.jersey_number, 0),
    'penalty_minutes', ge.penalty_minutes,
    'recorded_at', ge.recorded_at
  ) order by ge.period asc, ge.clock_seconds_remaining desc, ge.recorded_at asc), '[]'::jsonb)
  into ev_json
  from public.game_events ge
  left join public.players pl on pl.id = ge.player_id
  left join public.roster_memberships rm on rm.team_entry_id = ge.team_entry_id and rm.player_id = ge.player_id
  where ge.game_id = target_game
    and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id);

  return query select
    g_rec.id,
    g_rec.league_id,
    g_rec.league_name,
    g_rec.season_name,
    g_rec.division_name,
    g_rec.home_team_name,
    g_rec.away_team_name,
    coalesce(g_rec.venue_name, 'TBD'),
    coalesce(g_rec.rink_name, 'TBD'),
    g_rec.starts_at,
    g_rec.ends_at,
    g_rec.status,
    case when g_rec.status='final' then g_rec.home_score else v_home_score end,
    case when g_rec.status='final' then g_rec.away_score else v_away_score end,
    ev_json;
end;
$$;


-- The match sheets remain authoritative. Series edits and advancement share a
-- transaction. A late correction requires explicit, recorded commissioner review.
create table public.playoff_correction_reviews (
 id uuid primary key default gen_random_uuid(), series_id uuid not null references public.playoff_series(id),
 prior_winner uuid not null, proposed_winner uuid not null, reviewer uuid not null references auth.users(id),
 reason text not null check(length(trim(reason)) between 3 and 500),
 reviewed_at timestamptz not null default now()
);
alter table public.playoff_correction_reviews enable row level security;
revoke all on public.playoff_correction_reviews from public,anon,authenticated;
grant select on public.playoff_correction_reviews to authenticated;
create policy playoff_review_read on public.playoff_correction_reviews for select to authenticated
 using(exists(select 1 from public.playoff_series s where s.id=series_id and public.is_league_commissioner(s.league_id)));

-- Store the seed of the actual winner, including upsets, in either feeder order.
create or replace function public.advance_playoff_series_winner(target_series uuid)
returns boolean language plpgsql security definer set search_path='' as $$
declare src public.playoff_series; destination public.playoff_series; winners uuid[]; ranks int[];
begin
 select * into strict src from public.playoff_series where id=target_series;
 if auth.uid() is null or not public.is_league_commissioner(src.league_id)
 then raise exception using errcode='42501',message='ACCESS_REQUIRED'; end if;
 if src.next_series_id is null then return false; end if;
 select * into strict destination from public.playoff_series
  where id=src.next_series_id and league_id=src.league_id and tournament_id=src.tournament_id for update;
 select array_agg(winner_entry_id order by seed),array_agg(seed order by seed) into winners,ranks from (
   select winner_entry_id,case when winner_entry_id=high_seed_entry_id then high_seed_rank else low_seed_rank end seed
   from public.playoff_series where next_series_id=destination.id and winner_entry_id is not null
  ) feeder;
 if destination.high_seed_entry_id is not distinct from winners[1]
    and destination.low_seed_entry_id is not distinct from winners[2] then return true; end if;
 if destination.status='completed' then raise exception 'REOPEN_DOWNSTREAM_RESULT'; end if;
 update public.playoff_series set high_seed_entry_id=winners[1],high_seed_rank=ranks[1],
  low_seed_entry_id=winners[2],low_seed_rank=ranks[2] where id=destination.id;
 return true;
end; $$;

create function public.save_playoff_series(target_series uuid,high_wins int,low_wins int,winner uuid,review_reason text default null)
returns void language plpgsql security definer set search_path='' as $$
declare src public.playoff_series; destination public.playoff_series; needed int; next_started boolean;
begin
 select * into strict src from public.playoff_series where id=target_series for update;
 if auth.uid() is null or not public.is_league_commissioner(src.league_id)
 then raise exception using errcode='42501',message='ACCESS_REQUIRED'; end if;
 select case when format='best_of_3' then 2 else 1 end into needed
  from public.playoff_tournaments where id=src.tournament_id;
 if src.high_seed_entry_id is null or src.low_seed_entry_id is null
   or high_wins is null or low_wins is null or high_wins not between 0 and needed or low_wins not between 0 and needed
   or (high_wins=needed and low_wins=needed)
   or winner is distinct from (case when high_wins=needed then src.high_seed_entry_id when low_wins=needed then src.low_seed_entry_id end)
 then raise exception 'INVALID_SERIES_SCORE'; end if;
 if src.next_series_id is not null then
  select * into strict destination from public.playoff_series where id=src.next_series_id for update;
  next_started:=destination.status<>'scheduled' or exists(
    select 1 from public.games g where g.league_id=src.league_id and g.competition_stage='playoffs'
     and (g.started_at is not null or exists(select 1 from public.game_results r where r.game_id=g.id))
     and ((g.home_entry_id in (destination.high_seed_entry_id,destination.low_seed_entry_id)
       and g.away_entry_id in (destination.high_seed_entry_id,destination.low_seed_entry_id))
       or exists(select 1 from public.playoff_series_games sg where sg.series_id=destination.id and sg.game_id=g.id)));
  if next_started and src.winner_entry_id is distinct from winner then
   if winner is null or length(trim(coalesce(review_reason,''))) not between 3 and 500 then
    raise exception 'COMMISSIONER_REVIEW_REQUIRED';
   end if;
   insert into public.playoff_correction_reviews(series_id,prior_winner,proposed_winner,reviewer,reason)
    values(src.id,src.winner_entry_id,winner,auth.uid(),trim(review_reason));
  end if;
 end if;
 -- A commissioner may not contradict an existing approved single-game sheet.
 if needed=1 and winner is not null and exists(
  select 1 from public.games g left join public.game_results r on r.game_id=g.id
  where g.league_id=src.league_id and g.competition_stage='playoffs' and g.status<>'cancelled'
   and g.home_entry_id in (src.high_seed_entry_id,src.low_seed_entry_id)
   and g.away_entry_id in (src.high_seed_entry_id,src.low_seed_entry_id)
   and (r.status is distinct from 'approved' or winner<>case when r.home_score>r.away_score then g.home_entry_id else g.away_entry_id end)
 ) then raise exception 'REVIEW_GAME_SHEET_FIRST'; end if;
 update public.playoff_series set high_seed_wins=high_wins,low_seed_wins=low_wins,winner_entry_id=winner,
  status=case when winner is not null then 'completed' when high_wins+low_wins>0 then 'in_progress' else 'scheduled' end
  where id=target_series;
 if src.next_series_id is not null then perform public.advance_playoff_series_winner(src.id);
 else update public.playoff_tournaments set status=case when winner is null then 'active' else 'completed' end
   where id=src.tournament_id;
 end if;
end; $$;
revoke all on function public.save_playoff_series from public,anon;
grant execute on function public.save_playoff_series to authenticated;
revoke insert,update,delete on public.playoff_series,public.playoff_tournaments from authenticated,anon;
revoke execute on function public.advance_playoff_series_winner from public,authenticated,anon;

create or replace function public.generate_playoff_bracket(
  target_division uuid,
  tournament_name text,
  playoff_format text,
  team_count integer
)
returns uuid
language plpgsql
security definer
set search_path=''
as $$
<<bracket>>
declare
  div_rec public.divisions;
  existing_t public.playoff_tournaments;
  tournament_id uuid;
  seeded_teams uuid[];
  t_count integer;
  final_series_id uuid;
  semi1_id uuid;
  semi2_id uuid;
  qf1_id uuid;
  qf2_id uuid;
  qf3_id uuid;
  qf4_id uuid;
begin
  if auth.uid() is null then
    raise exception using errcode='42501', message='Authentication required';
  end if;

  select * into div_rec from public.divisions where id = target_division;
  if div_rec.id is null then
    raise exception using errcode='P0002', message='DIVISION_NOT_FOUND';
  end if;

  if not public.is_league_commissioner(div_rec.league_id) then
    raise exception using errcode='42501', message='Commissioner access required';
  end if;

  if playoff_format not in ('single_elimination', 'best_of_3') then
    raise exception using errcode='22023', message='Invalid playoff format';
  end if;

  if team_count not in (2, 4, 8) then
    raise exception using errcode='22023', message='Team count must be 2, 4, or 8';
  end if;

  if exists(select 1 from public.playoff_tournaments t join public.playoff_series s on s.tournament_id=t.id
    where t.division_id=target_division and (s.winner_entry_id is not null or s.status<>'scheduled'))
  then raise exception 'BRACKET_IN_PROGRESS'; end if;
  -- Remove existing tournament if re-generating
  delete from public.playoff_tournaments where division_id = target_division;

  -- Fetch seeded teams for this division
  with ranked as (
    select
      te.id as entry_id,
      row_number() over (
        order by
          coalesce(st.points, 0) desc,
          coalesce(st.wins, 0) desc,
          coalesce(st.goal_difference, 0) desc,
          t.name asc
      ) as seed_num
    from public.team_entries te
    join public.teams t on t.id = te.team_id and t.league_id = te.league_id
    left join public.get_season_standings(div_rec.season_id) st on st.team_entry_id = te.id
    where te.division_id = target_division
  )
  select array_agg(entry_id order by seed_num asc) into seeded_teams from ranked;

  t_count := coalesce(array_length(seeded_teams, 1), 0);
  if t_count < team_count then
    raise exception using errcode='22023', message='Division only has ' || t_count || ' teams, cannot seed ' || team_count;
  end if;

  insert into public.playoff_tournaments (
    league_id,
    division_id,
    season_id,
    name,
    format,
    team_count,
    status
  )
  values (
    div_rec.league_id,
    target_division,
    div_rec.season_id,
    trim(tournament_name),
    playoff_format,
    team_count,
    'active'
  )
  returning id into tournament_id;

  if team_count = 2 then
    -- Round 1: Final
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order,
      high_seed_entry_id, low_seed_entry_id,
      high_seed_rank, low_seed_rank, status
    ) values (
      div_rec.league_id, tournament_id, 1, 1,
      seeded_teams[1], seeded_teams[2],
      1, 2, 'scheduled'
    );

  elsif team_count = 4 then
    -- Round 2: Final
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order,
      status
    ) values (
      div_rec.league_id, tournament_id, 2, 1, 'scheduled'
    ) returning id into final_series_id;

    -- Round 1: Semifinals
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order,
      high_seed_entry_id, low_seed_entry_id,
      high_seed_rank, low_seed_rank,
      next_series_id, status
    ) values (
      div_rec.league_id, tournament_id, 1, 1,
      seeded_teams[1], seeded_teams[4],
      1, 4,
      final_series_id, 'scheduled'
    ), (
      div_rec.league_id, tournament_id, 1, 2,
      seeded_teams[2], seeded_teams[3],
      2, 3,
      final_series_id, 'scheduled'
    );

  elsif team_count = 8 then
    -- Round 3: Final
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order, status
    ) values (div_rec.league_id, tournament_id, 3, 1, 'scheduled')
    returning id into final_series_id;

    -- Round 2: Semifinals
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order, next_series_id, status
    ) values
      (div_rec.league_id, tournament_id, 2, 1, final_series_id, 'scheduled'),
      (div_rec.league_id, tournament_id, 2, 2, final_series_id, 'scheduled');

    select id into semi1_id from public.playoff_series ps where ps.tournament_id = bracket.tournament_id and round_number = 2 and series_order = 1;
    select id into semi2_id from public.playoff_series ps where ps.tournament_id = bracket.tournament_id and round_number = 2 and series_order = 2;

    -- Round 1: Quarterfinals
    insert into public.playoff_series (
      league_id, tournament_id, round_number, series_order,
      high_seed_entry_id, low_seed_entry_id, high_seed_rank, low_seed_rank,
      next_series_id, status
    ) values
      (div_rec.league_id, tournament_id, 1, 1, seeded_teams[1], seeded_teams[8], 1, 8, semi1_id, 'scheduled'),
      (div_rec.league_id, tournament_id, 1, 2, seeded_teams[4], seeded_teams[5], 4, 5, semi1_id, 'scheduled'),
      (div_rec.league_id, tournament_id, 1, 3, seeded_teams[2], seeded_teams[7], 2, 7, semi2_id, 'scheduled'),
      (div_rec.league_id, tournament_id, 1, 4, seeded_teams[3], seeded_teams[6], 3, 6, semi2_id, 'scheduled');
  end if;

  return tournament_id;
end;
$$;


-- Keep existing approved historical sheets on their original reporting basis.
-- New sheets require confirmation. An RSVP alone never counts for playoff entry.
alter table public.games add column verify_appearances boolean not null default true;
update public.games g set verify_appearances=false
 where exists(select 1 from public.game_results r where r.game_id=g.id and r.status='approved');

create or replace function public.get_season_skater_leaders(target_season uuid)
returns table(
  player_id uuid,
  display_name text,
  team_entry_id uuid,
  team_name text,
  jersey_number integer,
  player_position text,
  games_played bigint,
  goals bigint,
  assists bigint,
  points bigint,
  penalty_minutes bigint
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  target_league uuid;
begin
  select league_id into target_league from public.seasons where id = target_season;
  if target_league is null then
    raise exception using errcode='P0002', message='SEASON_NOT_FOUND';
  end if;

  return query
  with season_teams as (
    select
      te.id as team_entry_id,
      t.name as team_name
    from public.team_entries te
    join public.teams t on t.id = te.team_id and t.league_id = te.league_id
    join public.divisions d on d.id = te.division_id and d.league_id = te.league_id
    where d.season_id = target_season
  ),
  approved_games as (
    select
      g.id as game_id,
      g.home_entry_id,
      g.away_entry_id
    from public.games g
    join public.game_results gr on gr.game_id = g.id and gr.status = 'approved'
    where g.competition_stage='regular' and g.home_entry_id in (select st.team_entry_id from season_teams st)
  ),
  team_games as (
    select ag.game_id, ag.home_entry_id as team_entry_id from approved_games ag
    union all
    select ag.game_id, ag.away_entry_id as team_entry_id from approved_games ag
  ),
  roster_players as (
    select
      p.id as player_id,
      p.display_name,
      st.team_entry_id,
      st.team_name,
      rm.jersey_number,
      rm.position as player_position
    from public.roster_memberships rm
    join public.players p on p.id = rm.player_id
    join season_teams st on st.team_entry_id = rm.team_entry_id
    where rm.status = 'active'
      and rm.position in ('F', 'D', 'C', 'LW', 'RW')
  ),
  player_gp as (
    select
      rp.player_id,
      count(distinct tg.game_id)::bigint as gp
    from roster_players rp
    join team_games tg on tg.team_entry_id = rp.team_entry_id
    where exists(select 1 from public.game_appearances ap where ap.game_id=tg.game_id and ap.player_id=rp.player_id and ap.team_entry_id=tg.team_entry_id)
     or (exists(select 1 from public.games fixture where fixture.id=tg.game_id and not fixture.verify_appearances)
     and not exists(select 1 from public.game_attendance a where a.game_id=tg.game_id and a.player_id=rp.player_id and a.status='out'))
    group by rp.player_id
  ),
  player_goals as (
    select
      ge.player_id,
      count(*)::bigint as g_count
    from public.game_events ge
    join approved_games ag on ag.game_id = ge.game_id
    where ge.event_kind = 'goal'
      and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id)
    group by ge.player_id
  ),
  player_assists as (
    select
      a.assist_player_id as player_id,
      count(*)::bigint as a_count
    from (
      select ge.assist_one_id as assist_player_id
      from public.game_events ge
      join approved_games ag on ag.game_id = ge.game_id
      where ge.event_kind = 'goal' and ge.assist_one_id is not null
        and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id)
      union all
      select ge.assist_two_id as assist_player_id
      from public.game_events ge
      join approved_games ag on ag.game_id = ge.game_id
      where ge.event_kind = 'goal' and ge.assist_two_id is not null
        and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id)
    ) a
    group by a.assist_player_id
  ),
  player_pim as (
    select
      ge.player_id,
      coalesce(sum(ge.penalty_minutes), 0)::bigint as pim_count
    from public.game_events ge
    join approved_games ag on ag.game_id = ge.game_id
    where ge.event_kind = 'penalty'
      and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id)
    group by ge.player_id
  )
  select
    rp.player_id,
    rp.display_name,
    rp.team_entry_id,
    rp.team_name,
    rp.jersey_number,
    rp.player_position,
    coalesce(pgp.gp, 0)::bigint as games_played,
    coalesce(pg.g_count, 0)::bigint as goals,
    coalesce(pa.a_count, 0)::bigint as assists,
    (coalesce(pg.g_count, 0) + coalesce(pa.a_count, 0))::bigint as points,
    coalesce(pp.pim_count, 0)::bigint as penalty_minutes
  from roster_players rp
  left join player_gp pgp on pgp.player_id = rp.player_id
  left join player_goals pg on pg.player_id = rp.player_id
  left join player_assists pa on pa.player_id = rp.player_id
  left join player_pim pp on pp.player_id = rp.player_id
  order by
    (coalesce(pg.g_count, 0) + coalesce(pa.a_count, 0)) desc,
    coalesce(pg.g_count, 0) desc,
    coalesce(pa.a_count, 0) desc,
    coalesce(pp.pim_count, 0) asc,
    rp.display_name asc;
end;
$$;

create or replace function public.get_season_goalie_leaders(target_season uuid)
returns table(
  player_id uuid,
  display_name text,
  team_entry_id uuid,
  team_name text,
  jersey_number integer,
  games_played bigint,
  goals_against bigint,
  goals_against_average numeric,
  shutouts bigint
)
language plpgsql
stable
security definer
set search_path=''
as $$
declare
  target_league uuid;
begin
  select league_id into target_league from public.seasons where id = target_season;
  if target_league is null then
    raise exception using errcode='P0002', message='SEASON_NOT_FOUND';
  end if;

  return query
  with season_teams as (
    select
      te.id as team_entry_id,
      t.name as team_name
    from public.team_entries te
    join public.teams t on t.id = te.team_id and t.league_id = te.league_id
    join public.divisions d on d.id = te.division_id and d.league_id = te.league_id
    where d.season_id = target_season
  ),
  approved_games as (
    select
      g.id as game_id,
      g.home_entry_id,
      g.away_entry_id
    from public.games g
    join public.game_results gr on gr.game_id = g.id and gr.status = 'approved'
    where g.competition_stage='regular' and g.home_entry_id in (select st.team_entry_id from season_teams st)
  ),
  team_games as (
    select ag.game_id, ag.home_entry_id as team_entry_id from approved_games ag
    union all
    select ag.game_id, ag.away_entry_id as team_entry_id from approved_games ag
  ),
  goalies as (
    select
      p.id as player_id,
      p.display_name,
      st.team_entry_id,
      st.team_name,
      rm.jersey_number
    from public.roster_memberships rm
    join public.players p on p.id = rm.player_id
    join season_teams st on st.team_entry_id = rm.team_entry_id
    where rm.status = 'active'
      and rm.position = 'G'
  ),
  team_game_ga as (
    select
      tg.team_entry_id,
      tg.game_id,
      count(ge.id)::bigint as ga_in_game
    from team_games tg
    left join public.game_events ge
      on ge.game_id = tg.game_id
      and ge.event_kind = 'goal'
      and ge.team_entry_id <> tg.team_entry_id
      and not exists (select 1 from public.game_event_voids gv where gv.event_id = ge.id)
    group by tg.team_entry_id, tg.game_id
  ),
  goalie_stats as (
    select
      g.player_id,
      count(distinct tg.game_id)::bigint as gp,
      coalesce(sum(ga.ga_in_game), 0)::bigint as total_ga,
      count(case when coalesce(ga.ga_in_game, 0) = 0 then 1 end)::bigint as so
    from goalies g
    join team_games tg on tg.team_entry_id = g.team_entry_id
    left join team_game_ga ga on ga.game_id = tg.game_id and ga.team_entry_id = g.team_entry_id
    where exists(select 1 from public.game_appearances ap where ap.game_id=tg.game_id and ap.player_id=g.player_id and ap.team_entry_id=tg.team_entry_id)
     or (exists(select 1 from public.games fixture where fixture.id=tg.game_id and not fixture.verify_appearances)
     and not exists(select 1 from public.game_attendance a where a.game_id=tg.game_id and a.player_id=g.player_id and a.status='out'))
    group by g.player_id
  )
  select
    g.player_id,
    g.display_name,
    g.team_entry_id,
    g.team_name,
    g.jersey_number,
    coalesce(gs.gp, 0)::bigint as games_played,
    coalesce(gs.total_ga, 0)::bigint as goals_against,
    case
      when coalesce(gs.gp, 0) > 0 then round((coalesce(gs.total_ga, 0)::numeric / gs.gp), 2)
      else 0.00
    end as goals_against_average,
    coalesce(gs.so, 0)::bigint as shutouts
  from goalies g
  left join goalie_stats gs on gs.player_id = g.player_id
  order by
    case when coalesce(gs.gp, 0) > 0 then round((coalesce(gs.total_ga, 0)::numeric / gs.gp), 2) else 999 end asc,
    coalesce(gs.so, 0) desc,
    coalesce(gs.gp, 0) desc,
    g.display_name asc;
end;
$$;

create or replace function public.get_live_scoreboard(target_game uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare fixture public.games;board jsonb;
begin
 select * into fixture from public.games where id=target_game;
 if auth.uid() is null or fixture.id is null or fixture.status<>'scheduled'
  or not public.is_league_member(fixture.league_id) then
  raise exception using errcode='42501',message='Scheduled league-member access required';
 end if;

 select jsonb_build_object(
  'game_id',fixture.id,
  'home_entry_id',fixture.home_entry_id,
  'away_entry_id',fixture.away_entry_id,
  'home_score',(select count(*) from public.game_events e
   where e.game_id=fixture.id and e.league_id=fixture.league_id
    and e.event_kind='goal' and e.team_entry_id=fixture.home_entry_id
    and not exists(select 1 from public.game_event_voids v where v.event_id=e.id)),
  'away_score',(select count(*) from public.game_events e
   where e.game_id=fixture.id and e.league_id=fixture.league_id
    and e.event_kind='goal' and e.team_entry_id=fixture.away_entry_id
    and not exists(select 1 from public.game_event_voids v where v.event_id=e.id)),
  'events',coalesce((
   select jsonb_agg(jsonb_build_object(
    'id',recent.id,'event_kind',recent.event_kind,'team_entry_id',recent.team_entry_id,
    'period',recent.period,'clock_seconds_remaining',recent.clock_seconds_remaining,
    'penalty_minutes',recent.penalty_minutes,'recorded_at',recent.recorded_at
   ) order by recent.recorded_at desc,recent.id desc)
   from (
    select e.id,e.event_kind,e.team_entry_id,e.period,e.clock_seconds_remaining,e.penalty_minutes,e.recorded_at
    from public.game_events e
    where e.game_id=fixture.id and e.league_id=fixture.league_id
     and not exists(select 1 from public.game_event_voids v where v.event_id=e.id)
    order by e.recorded_at desc,e.id desc limit 50
   ) recent
  ),'[]'::jsonb),
  'snapshot_at',statement_timestamp()
 ) into board;
 board:=board || coalesce((select jsonb_build_object('home_score',r.home_score,'away_score',r.away_score)
   from public.game_results r where r.game_id=fixture.id and r.status='approved'),'{}'::jsonb);
 return board;
end; $$;

commit;
