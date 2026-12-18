begin;

-- A fixture keeps its scheduling state while its game sheet goes through review.
alter table public.games add column started_at timestamptz;
update public.games g set started_at=first_event.at
from (select game_id,min(recorded_at) as at from public.game_events group by game_id) first_event
where first_event.game_id=g.id;

create function public.start_league_game(target_league uuid,target_game uuid)
returns void language plpgsql security definer set search_path='' as $$
declare fixture public.games;
begin
 if auth.uid() is null or not public.is_league_commissioner(target_league) then
  raise exception using errcode='42501',message='ACCESS_REQUIRED';
 end if;
 select * into fixture from public.games where id=target_game and league_id=target_league for update;
 if fixture.id is null or fixture.status<>'scheduled' or exists(
   select 1 from public.game_results where game_id=target_game and status<>'correction'
 ) then raise exception 'GAME_NOT_EDITABLE'; end if;
 update public.games set started_at=now() where id=target_game and started_at is null;
end; $$;
revoke all on function public.start_league_game from public,anon;
grant execute on function public.start_league_game to authenticated;

-- Preserve the normal timekeeper, roster, eligibility and retry checks.
create or replace function public.add_game_event(
 target_game uuid,client_event uuid,event_type text,target_entry uuid,target_period integer,
 clock_remaining integer,target_player uuid,assist_one uuid,assist_two uuid,penalty_duration integer
) returns uuid language plpgsql security definer set search_path='' as $$
declare fixture public.games; settings public.season_settings; existing public.game_events; saved uuid; target_season uuid;
begin
 select * into fixture from public.games where id=target_game for update;
 if auth.uid() is null or fixture.id is null or fixture.status<>'scheduled'
  or (not public.is_league_commissioner(fixture.league_id) and not exists(
   select 1 from public.game_officials o where o.game_id=fixture.id and o.user_id=auth.uid() and o.role='timekeeper'
  )) then
  raise exception using errcode='42501',message='Assigned timekeeper access required';
 end if;

 select d.season_id into target_season from public.team_entries e
 join public.divisions d on d.id=e.division_id and d.league_id=e.league_id
 where e.id=fixture.home_entry_id and e.league_id=fixture.league_id;
 select * into settings from public.season_settings s where s.season_id=target_season and s.league_id=fixture.league_id;
 if settings.season_id is null then raise exception using errcode='P0001',message='SEASON_SETTINGS_REQUIRED'; end if;
 if client_event is null or event_type is null or event_type not in ('goal','penalty')
  or target_period is null or clock_remaining is null or not (
    (target_period between 1 and settings.period_count and clock_remaining between 0 and settings.period_minutes*60)
    or (fixture.competition_stage='playoffs' and target_period=settings.period_count+1
        and target_period<=10 and clock_remaining between 0 and 300)
  ) then
  raise exception using errcode='22023',message='INVALID_GAME_EVENT';
 end if;
 if target_entry is null or target_entry not in(fixture.home_entry_id,fixture.away_entry_id) then
  raise exception using errcode='22023',message='INVALID_GAME_TEAM';
 end if;
 if not exists(select 1 from public.roster_memberships r
  where r.league_id=fixture.league_id and r.team_entry_id=target_entry and r.player_id=target_player and r.status='active')
 then raise exception using errcode='22023',message='PLAYER_NOT_ACTIVE_ON_TEAM'; end if;

 if event_type='goal' then
  if penalty_duration is not null then raise exception using errcode='22023',message='INVALID_GAME_EVENT'; end if;
  if assist_one is not null and (assist_one=target_player or not exists(select 1 from public.roster_memberships r
   where r.league_id=fixture.league_id and r.team_entry_id=target_entry and r.player_id=assist_one and r.status='active'))
  then raise exception using errcode='22023',message='INVALID_ASSIST'; end if;
  if assist_two is not null and (assist_two=target_player or assist_two is not distinct from assist_one or not exists(select 1 from public.roster_memberships r
   where r.league_id=fixture.league_id and r.team_entry_id=target_entry and r.player_id=assist_two and r.status='active'))
  then raise exception using errcode='22023',message='INVALID_ASSIST'; end if;
 elsif penalty_duration is null or penalty_duration not in(2,4,5,10) or assist_one is not null or assist_two is not null then
  raise exception using errcode='22023',message='INVALID_PENALTY';
 end if;

 select * into existing from public.game_events e where e.game_id=fixture.id and e.client_event_id=client_event;
 if existing.id is not null then
  if existing.event_kind is distinct from event_type or existing.team_entry_id is distinct from target_entry
   or existing.period is distinct from target_period or existing.clock_seconds_remaining is distinct from clock_remaining
   or existing.player_id is distinct from target_player or existing.assist_one_id is distinct from assist_one
   or existing.assist_two_id is distinct from assist_two or existing.penalty_minutes is distinct from penalty_duration then
   raise exception using errcode='P0001',message='EVENT_IDEMPOTENCY_CONFLICT';
  end if;
  return existing.id;
 end if;

 -- Check retries first so a retransmitted winner returns the original event.
 if fixture.competition_stage='playoffs' then
  if exists(select 1 from public.game_events e where e.game_id=fixture.id
    and e.period>settings.period_count and e.event_kind='goal'
    and not exists(select 1 from public.game_event_voids v where v.event_id=e.id))
  then raise exception using errcode='22023',message='OVERTIME_COMPLETE'; end if;
  if target_period>settings.period_count and (
    select count(*) filter(where e.team_entry_id=fixture.home_entry_id)
         <>count(*) filter(where e.team_entry_id=fixture.away_entry_id)
    from public.game_events e where e.game_id=fixture.id and e.event_kind='goal'
     and not exists(select 1 from public.game_event_voids v where v.event_id=e.id)
  ) then raise exception using errcode='22023',message='OVERTIME_REQUIRES_TIE'; end if;
 end if;
 update public.games set started_at=now() where id=fixture.id and started_at is null;
 insert into public.game_events(game_id,league_id,client_event_id,event_kind,team_entry_id,period,
  clock_seconds_remaining,player_id,assist_one_id,assist_two_id,penalty_minutes,recorded_by)
 values(fixture.id,fixture.league_id,client_event,event_type,target_entry,target_period,
  clock_remaining,target_player,assist_one,assist_two,penalty_duration,auth.uid())
 returning id into saved;
 return saved;
end; $$;


-- Guard both submission and approval, including pending results from older builds.
create function public.check_playoff_result() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 periods integer;
 ot_goals integer;
 regulation_margin integer;
begin
 if new.status='correction' or not exists (
  select 1 from public.games g where g.id=new.game_id and g.competition_stage='playoffs'
 ) then return new; end if;
 if new.decision='tie' or new.home_score=new.away_score then
  raise exception using errcode='22023',message='PLAYOFF_TIE';
 end if;
 select ss.period_count into periods from public.team_entries te
 join public.divisions d on d.id=te.division_id
 join public.season_settings ss on ss.season_id=d.season_id
 where te.id=new.home_entry_id;
 select count(*) filter(where e.period>periods),
  count(*) filter(where e.period<=periods and e.team_entry_id=new.home_entry_id)
  - count(*) filter(where e.period<=periods and e.team_entry_id=new.away_entry_id)
 into ot_goals,regulation_margin
 from public.game_events e where e.game_id=new.game_id and e.event_kind='goal'
  and not exists(select 1 from public.game_event_voids v where v.event_id=e.id);
 if (new.decision='overtime' and (ot_goals<>1 or regulation_margin<>0 or abs(new.home_score-new.away_score)<>1))
    or (new.decision<>'overtime' and ot_goals<>0) then
  raise exception using errcode='22023',message='INVALID_OVERTIME_RESULT';
 end if;
 return new;
end; $$;
revoke all on function public.check_playoff_result() from public,anon,authenticated;
create trigger guard_playoff_result before insert or update on public.game_results
for each row execute function public.check_playoff_result();

-- Regular standings and season leader tables stop at the end of the regular schedule.
create or replace function public.get_season_standings(target_season uuid)
returns table(
 division_id uuid,division_name text,team_entry_id uuid,team_name text,rank bigint,
 games_played bigint,wins bigint,ties bigint,losses bigint,overtime_losses bigint,
 goals_for bigint,goals_against bigint,goal_difference bigint,penalty_minutes bigint,
 points bigint,head_to_head_points bigint
) language plpgsql stable security definer set search_path='' as $$
declare target_league uuid;
begin
 select league_id into target_league from public.seasons where id=target_season;
 if target_league is null then
  raise exception using errcode='P0002',message='SEASON_NOT_FOUND';
 end if;
 return query
 with teams as (
  select e.id team_entry_id,e.division_id,d.name division_name,t.name team_name,s.league_id,
   coalesce(ss.win_points,2) win_points,coalesce(ss.tie_points,1) tie_points,
   coalesce(ss.loss_points,0) loss_points,coalesce(ss.overtime_loss_points,1) overtime_loss_points,
   coalesce(ss.standings_tiebreakers,array['wins','goal_difference','goals_for','head_to_head','fewest_penalties']::text[]) tie_order
  from public.team_entries e
  join public.divisions d on d.id=e.division_id and d.league_id=e.league_id
  join public.teams t on t.id=e.team_id and t.league_id=e.league_id
  join public.seasons s on s.id=d.season_id and s.league_id=d.league_id
  left join public.season_settings ss on ss.season_id=s.id and ss.league_id=s.league_id
  where s.id=target_season
 ), approved_games as (
  select r.game_id,r.home_entry_id,r.away_entry_id,r.home_score,r.away_score,
   r.home_penalty_minutes,r.away_penalty_minutes,r.decision
  from public.game_results r join public.games g on g.id=r.game_id and g.competition_stage='regular'
  where r.league_id=target_league and r.status='approved'
 ), sides as (
  select t.division_id,t.team_entry_id,r.away_entry_id opponent_id,r.home_score goals_for,r.away_score goals_against,
   r.home_penalty_minutes penalty_minutes,r.decision,
   case when r.home_score=r.away_score then 'tie'
    when r.home_score>r.away_score then 'win'
    when r.decision in ('overtime','shootout') then 'overtime_loss' else 'loss' end outcome,
   case when r.home_score=r.away_score then t.tie_points
    when r.home_score>r.away_score then t.win_points
    when r.decision in ('overtime','shootout') then t.overtime_loss_points else t.loss_points end awarded_points
  from approved_games r join teams t on t.team_entry_id=r.home_entry_id
  union all
  select t.division_id,t.team_entry_id,r.home_entry_id opponent_id,r.away_score goals_for,r.home_score goals_against,
   r.away_penalty_minutes penalty_minutes,r.decision,
   case when r.home_score=r.away_score then 'tie'
    when r.away_score>r.home_score then 'win'
    when r.decision in ('overtime','shootout') then 'overtime_loss' else 'loss' end outcome,
   case when r.home_score=r.away_score then t.tie_points
    when r.away_score>r.home_score then t.win_points
    when r.decision in ('overtime','shootout') then t.overtime_loss_points else t.loss_points end awarded_points
  from approved_games r join teams t on t.team_entry_id=r.away_entry_id
 ), totals as (
  select t.division_id,t.team_entry_id,t.division_name,t.team_name,t.tie_order,
   count(s.team_entry_id)::bigint games_played,
   count(*) filter(where s.outcome='win')::bigint wins,
   count(*) filter(where s.outcome='tie')::bigint ties,
   count(*) filter(where s.outcome='loss')::bigint losses,
   count(*) filter(where s.outcome='overtime_loss')::bigint overtime_losses,
   coalesce(sum(s.goals_for),0)::bigint goals_for,
   coalesce(sum(s.goals_against),0)::bigint goals_against,
   coalesce(sum(s.goals_for-s.goals_against),0)::bigint goal_difference,
   coalesce(sum(s.penalty_minutes),0)::bigint penalty_minutes,
   coalesce(sum(s.awarded_points),0)::bigint points
  from teams t left join sides s on s.team_entry_id=t.team_entry_id
  group by t.division_id,t.team_entry_id,t.division_name,t.team_name,t.tie_order
 ), head_to_head as (
  select s.team_entry_id,coalesce(sum(s.awarded_points),0)::bigint head_to_head_points
  from sides s join totals own on own.team_entry_id=s.team_entry_id
  join totals opponent on opponent.team_entry_id=s.opponent_id
   and opponent.division_id=own.division_id and opponent.points=own.points
  group by s.team_entry_id
 ), ranked as (
  select t.*,coalesce(h.head_to_head_points,0)::bigint head_to_head_points,
   row_number() over(partition by t.division_id order by t.points desc,
    case when t.tie_order[1]='wins' then t.wins end desc,
    case when t.tie_order[1]='head_to_head' then coalesce(h.head_to_head_points,0) end desc,
    case when t.tie_order[1]='goal_difference' then t.goal_difference end desc,
    case when t.tie_order[1]='goals_for' then t.goals_for end desc,
    case when t.tie_order[1]='fewest_penalties' then t.penalty_minutes end asc,
    case when t.tie_order[2]='wins' then t.wins end desc,
    case when t.tie_order[2]='head_to_head' then coalesce(h.head_to_head_points,0) end desc,
    case when t.tie_order[2]='goal_difference' then t.goal_difference end desc,
    case when t.tie_order[2]='goals_for' then t.goals_for end desc,
    case when t.tie_order[2]='fewest_penalties' then t.penalty_minutes end asc,
    case when t.tie_order[3]='wins' then t.wins end desc,
    case when t.tie_order[3]='head_to_head' then coalesce(h.head_to_head_points,0) end desc,
    case when t.tie_order[3]='goal_difference' then t.goal_difference end desc,
    case when t.tie_order[3]='goals_for' then t.goals_for end desc,
    case when t.tie_order[3]='fewest_penalties' then t.penalty_minutes end asc,
    case when t.tie_order[4]='wins' then t.wins end desc,
    case when t.tie_order[4]='head_to_head' then coalesce(h.head_to_head_points,0) end desc,
    case when t.tie_order[4]='goal_difference' then t.goal_difference end desc,
    case when t.tie_order[4]='goals_for' then t.goals_for end desc,
    case when t.tie_order[4]='fewest_penalties' then t.penalty_minutes end asc,
    case when t.tie_order[5]='wins' then t.wins end desc,
    case when t.tie_order[5]='head_to_head' then coalesce(h.head_to_head_points,0) end desc,
    case when t.tie_order[5]='goal_difference' then t.goal_difference end desc,
    case when t.tie_order[5]='goals_for' then t.goals_for end desc,
    case when t.tie_order[5]='fewest_penalties' then t.penalty_minutes end asc,
    lower(t.team_name),t.team_entry_id) rank
  from totals t left join head_to_head h on h.team_entry_id=t.team_entry_id
 )
 select r.division_id,r.division_name,r.team_entry_id,r.team_name,r.rank,
  r.games_played,r.wins,r.ties,r.losses,r.overtime_losses,r.goals_for,r.goals_against,
  r.goal_difference,r.penalty_minutes,r.points,r.head_to_head_points
 from ranked r order by r.division_name,r.rank;
end; $$;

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
    where not exists (
      select 1 from public.game_attendance ga
      where ga.game_id = tg.game_id
        and ga.player_id = rp.player_id
        and ga.status = 'out'
    )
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
    where not exists (
      select 1 from public.game_attendance a
      where a.game_id = tg.game_id
        and a.player_id = g.player_id
        and a.status = 'out'
    )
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

-- Publish the game sheet status without changing fixture scheduling constraints.
create or replace function public.get_public_schedule(target_league uuid, target_season uuid default null)
returns table(
  game_id uuid,
  season_id uuid,
  season_name text,
  division_id uuid,
  division_name text,
  home_entry_id uuid,
  home_team_name text,
  away_entry_id uuid,
  away_team_name text,
  venue_name text,
  rink_name text,
  time_zone text,
  starts_at timestamptz,
  ends_at timestamptz,
  status text,
  home_score integer,
  away_score integer,
  decision text
)
language plpgsql
stable
security definer
set search_path=''
as $$
begin
  return query
  select
    g.id as game_id,
    s.id as season_id,
    s.name as season_name,
    d.id as division_id,
    d.name as division_name,
    g.home_entry_id,
    ht.name as home_team_name,
    g.away_entry_id,
    at.name as away_team_name,
    coalesce(v.name, 'TBD') as venue_name,
    coalesce(r.name, 'TBD') as rink_name,
    coalesce(v.time_zone, 'America/Toronto') as time_zone,
    g.starts_at,
    g.ends_at,
    case when gr.status='approved' then 'final'
         when gr.status='pending' then 'pending'
         when g.status='scheduled' and g.started_at is not null then 'in_progress'
         else g.status end,
    case when gr.status='approved' then gr.home_score end,
    case when gr.status='approved' then gr.away_score end,
    case when gr.status='approved' then gr.decision end
  from public.games g
  join public.team_entries he on he.id = g.home_entry_id and he.league_id = g.league_id
  join public.teams ht on ht.id = he.team_id and ht.league_id = he.league_id
  join public.divisions d on d.id = he.division_id and d.league_id = he.league_id
  join public.seasons s on s.id = d.season_id and s.league_id = d.league_id
  join public.team_entries ae on ae.id = g.away_entry_id and ae.league_id = g.league_id
  join public.teams at on at.id = ae.team_id and at.league_id = ae.league_id
  left join public.rinks r on r.id = g.rink_id and r.league_id = g.league_id
  left join public.venues v on v.id = r.venue_id and v.league_id = r.league_id
  left join public.game_results gr on gr.game_id = g.id and gr.league_id = g.league_id
  where g.league_id = target_league
    and g.status <> 'draft'
    and (target_season is null or s.id = target_season)
  order by g.starts_at asc;
end;
$$;

-- 3. Public Game Center: live score, period, clock, and event timeline for published games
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
    g.home_entry_id, g.away_entry_id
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
    v_home_score,
    v_away_score,
    ev_json;
end;
$$;

commit;
