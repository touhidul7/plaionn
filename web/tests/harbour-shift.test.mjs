import {previewRoster,cad} from "../src/lib/admin-import.ts";
import {startInUtc} from "../src/lib/schedule-schema.ts";
import {randomUUID} from "node:crypto";
const csv=`Anchor Kings,Ian Moss,1,G,a01@example.com
Anchor Kings,Theo Hall,2,D,a02@example.com
Anchor Kings,Ben Rice,3,D,a03@example.com
Anchor Kings,Luis Vega,4,D,a04@example.com
Anchor Kings,Sam Buck,5,D,a05@example.com
Anchor Kings,Cole Nash,6,F,a06@example.com
Anchor Kings,Ray Bell,7,F,a07@example.com
Anchor Kings,Drew Fox,8,F,a08@example.com
Anchor Kings,Kai Wong,9,F,a09@example.com
Anchor Kings,Jay Lowe,10,F,a10@example.com
Anchor Kings,Alex Gill,11,F,a11@example.com
Anchor Kings,Noah May,12,F,a12@example.com
Boiler Room,Finn Day,1,G,b01@example.com
Boiler Room,Owen Lane,2,D,b02@example.com
Boiler Room,Milo Shah,3,D,b03@example.com
Boiler Room,Dean Kerr,4,D,b04@example.com
Boiler Room,Will Ames,5,D,b05@example.com
Boiler Room,Nico West,6,F,b06@example.com
Boiler Room,Seth King,7,F,b07@example.com
Boiler Room,Rob Hill,8,F,b08@example.com
Boiler Room,Leo Grant,9,F,b09@example.com
Boiler Room,Cam Wu,10,F,b10@example.com
Boiler Room,Adam North,11,F,b11@example.com
Boiler Room,Jules Grey,12,F,b12@example.com
Canal Dogs,Zane Wood,1,G,c01@example.com
Canal Dogs,Pat Ellis,2,D,c02@example.com
Canal Dogs,Max Ford,3,D,c03@example.com
Canal Dogs,Joe Chan,4,D,c04@example.com
Canal Dogs,Dan Price,5,D,c05@example.com
Canal Dogs,Evan Birch,6,F,c06@example.com
Canal Dogs,Ash Singh,7,F,c07@example.com
Canal Dogs,Matt Dean,8,F,c08@example.com
Canal Dogs,Liam Cruz,9,F,c09@example.com
Canal Dogs,Ty Moss,10,F,c10@example.com
Canal Dogs,Cal Yu,11,F,c11@example.com
Canal Dogs,Gus Kent,12,F,c12@example.com
Dock Saints,Ryan Cole,1,G,d01@example.com
Dock Saints,Jack Dale,2,D,d02@example.com
Dock Saints,Mo Ali,3,D,d03@example.com
Dock Saints,Henry Stone,4,D,d04@example.com
Dock Saints,Tom Fry,5,D,d05@example.com
Dock Saints,Vic Brooks,6,F,d06@example.com
Dock Saints,Ari Reed,7,F,d07@example.com
Dock Saints,Neil Lee,8,F,d08@example.com
Dock Saints,Dylan Park,9,F,d09@example.com
Dock Saints,Chris Hart,10,F,d10@example.com
Dock Saints,Jay Roy,11,F,d11@example.com
Dock Saints,Alex Gill,12,F,d12@example.com`;
const fixtures=[["01", "20:00", "A", "4", "2", "B"], ["02", "21:15", "C", "1", "1", "D"], ["03", "20:00", "C", "2", "3", "A"], ["04", "21:15", "D", "3", "1", "B"], ["05", "20:00", "A", "2", "2", "D"], ["06", "21:15", "B", "4", "0", "C"], ["07", "20:00", "D", "3", "2", "C"], ["08", "21:15", "B", "3", "2", "A"], ["09", "20:00", "C", "2", "1", "B"], ["10", "21:15", "D", "1", "4", "A"], ["11", "20:00", "B", "3", "2", "D"], ["12", "21:15", "A", "5", "1", "C"]];
import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

test("Harbour Shift | isolated admin replay", async (t) => {
  const original = new PGlite();
  let pg = original;
  t.after(()=>original.close());
  await pg.exec(`
    create role anon; create role service_role bypassrls;
    create role authenticated;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      email text,
      email_confirmed_at timestamptz,
      raw_app_meta_data jsonb default '{}'
    );
    create schema storage;
    create table storage.buckets (
      id text primary key,
      name text not null,
      public boolean not null,
      file_size_limit bigint,
      allowed_mime_types text[]
    );
    create table storage.objects (
      bucket_id text not null,
      name text not null,
      primary key(bucket_id, name)
    );
    alter table storage.objects enable row level security;
    create or replace function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    grant usage on schema auth, public, storage to authenticated, anon;
    grant execute on function auth.uid() to authenticated, anon;
    grant select, insert, delete on storage.objects to authenticated;
  `);

  const migrationsDir = path.join(__dirname, "../supabase/migrations");
  const files = (await fs.readdir(migrationsDir))
    .filter((f) => f.endsWith(".sql"))
    .sort();

  for (const filename of files) {
    const sql = await fs.readFile(path.join(migrationsDir, filename), "utf8");
    try { await pg.exec(sql); } catch (err) {
      const offset=Number(err.position);
      console.error(filename,err.where,sql.slice(offset-75,offset+75));
      throw err;
    }
  }


  const q=async(sql,...args)=>(await pg.query(sql,args)).rows;
  const one=async(sql,...args)=>Object.values((await q(sql,...args))[0])[0];
  const ids={};
  for(const role of ["admin","commissioner","manager","player","scheduler","finance","timekeeper","referee","organization"]){
    ids[role]=randomUUID();
    await q("insert into auth.users(id,email) values($1,$2)",ids[role],role+"@example.com");
  }
  const login=async role=>{
    await pg.exec("reset role;set role authenticated");
    await q("select set_config('request.jwt.claim.sub',$1,false)",ids[role]);
  };
  await q("insert into platform_administrators values($1,'super_admin')",ids.admin);
  const setup=host=>one("select setup_league('Harbour Shift Hockey League',$1,'Winter 2027',$2,'commissioner@example.com',true,true,'{}')",host,ids.commissioner);
  const lid=await setup("hshl-w27.plaionn.brittosoft.online");
  await assert.rejects(setup("HSHL-W27.plaionn.brittosoft.online"),{code:"23505"});
  assert.equal(await one("select count(*)::int from sandbox_inbox"),1);
  const season=await one("select id from seasons where league_id=$1",lid);
  const div=await one("insert into divisions(league_id,season_id,name) values($1,$2,'Men’s C') returning id",lid,season);
  for(const [role,key] of [["league_admin","scheduler"],["finance_manager","finance"],["timekeeper","timekeeper"],["referee","referee"],["player","player"]])
    await q("insert into league_memberships values($1,$2,$3)",lid,ids[key],role);
  const sync = (before, after) => q("select sync_admin_memberships($1,$2,$3)", ids.player, JSON.stringify(before), JSON.stringify(after));
  const scoped = [{role:"League Admin", leagueId:lid}];
  await pg.exec("set role service_role");
  await sync([],scoped);
  await assert.rejects(sync(scoped,[{role:"Commissioner", leagueId:randomUUID()}]),{code:"23503"});
  await pg.exec("reset role");
  assert.equal(await one("select count(*)::int from league_memberships where user_id=$1",ids.player),2);
  await sync(scoped,[]);
  assert.equal(await one("select role from league_memberships where user_id=$1",ids.player),"player");
  await login("player");
  await assert.rejects(sync([],scoped),{code:"42501"});
  const roster=async(items,division=div)=>one("select save_admin_roster($1,$2,$3)",lid,division,JSON.stringify(items));
  const {rows,errors,teamCount}=previewRoster(csv);
  assert.deepEqual(errors,[]);
  assert.equal(teamCount,4);
  const weekTwo=rows.find(r=>r.email==="c09@example.com");
  const opening=rows.filter(r=>r!==weekTwo);
  assert.equal(opening.length,47);
  const teams=[...new Set(rows.map(r=>r.team))];
  await login("commissioner");
  for(const name of teams) await q("select create_team_with_entry($1,$2,$3)",lid,div,name);
  const entries=await q("select e.id,t.name from team_entries e join teams t on e.team_id=t.id order by t.name");
  const [A,B,C,D]=entries.map(e=>e.id);
  const ian={...rows[0],entry:A};
  await login("admin");
  assert.equal(await roster([ian],null),1);
  assert.equal(await roster([{...ian,email:""}],null),0);
  await assert.rejects(roster([rows[1],{...rows[2],number:1}]),/NUMBER_TAKEN/);
  assert.equal(await one("select count(*)::int from roster_memberships"),1);
  assert.equal(await roster(opening),46);
  assert.equal(await roster(opening),0);
  const counts=()=>q("select count(*)::int as n from roster_memberships r join team_entries e on e.id=r.team_entry_id join teams t on t.id=e.team_id group by t.name order by t.name");
  assert.deepEqual((await counts()).map(r=>r.n),[12,12,11,12]);
  assert.equal(await one("select count(*)::int from players where display_name='Alex Gill'"),2);
  assert.deepEqual(await q("select jersey_number,position from roster_memberships join players on player_id=players.id where display_name='Ian Moss'"),[{jersey_number:1,position:"G"}]);
  const snapshot=await pg.dumpDataDir();
  await login("manager");
  await assert.rejects(roster([ian],null),{code:"42501"});
  // The other league exists on an isolated transaction so it cannot alter season totals.
  await pg.exec("reset role;begin");
  const liam=randomUUID();
  await q("insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data) values($1,$2,now(),jsonb_build_object('sandbox',true))",liam,weekTwo.email);
  const other=await one("select setup_league('Mill Sunday','mill-sunday.plaionn.brittosoft.online','Winter 2027',$1,'commissioner@example.com',true,true,'{}')",ids.commissioner);
  const otherDiv=await one("insert into divisions(league_id,season_id,name) select $1,id,'Men’s C' from seasons where league_id=$1 returning id",other);
  await login("commissioner");
  await q("select save_admin_roster($1,$2,$3)",other,otherDiv,JSON.stringify([{...weekTwo,number:17}]));
  assert.equal(await roster([{...weekTwo,email:weekTwo.email.toUpperCase()}]),1);
  await pg.exec("reset role");
  const jerseys=await q("select r.jersey_number, r.player_id from roster_memberships r join players p on r.player_id=p.id where p.owner_user_id=$1 order by r.jersey_number",liam);
  assert.deepEqual(jerseys.map(row=>row.jersey_number),[9,17]);
  assert.equal(jerseys[0].player_id,jerseys[1].player_id);
  await pg.exec("rollback");
  await login("commissioner");
  assert.equal(await roster([weekTwo]),1);
  assert.equal(await one("select count(*)::int from league_players where league_id=$1",lid),48);
  await q("select create_venue($1,'Breakwater Centre','Hamilton','America/Toronto','Pad 1')",lid);
  const pad=await one("select id from rinks where league_id=$1",lid);
  const clubs={A,B,C,D};
  const games=fixtures.map(([n,time,h,,,a])=>{
    const date=new Date(Date.UTC(2027,0,10+7*Math.floor((Number(n)-1)/2))).toISOString().slice(0,10);
    return {homeEntryId:clubs[h],awayEntryId:clubs[a],rinkId:pad,duration:60,status:"scheduled",startsAt:startInUtc(date+"T"+time,"America/Toronto")};
  });
  const save=items=>one("select import_admin_games($1,$2)",lid,JSON.stringify(items));
  assert.equal(games[0].startsAt,"2027-01-11T01:00:00Z");
  assert.equal(await save([games[0]]),1);
  await assert.rejects(save([games[1],{...games[2],startsAt:games[0].startsAt}]),/RINK_CONFLICT/);
  assert.equal(await one("select count(*)::int from games"),1);
  await login("scheduler");
  assert.equal(await save(games),11);
  assert.equal(await save(games),0);
  await assert.rejects(roster([ian],null),{code:"42501"});
  assert.equal(await one("select count(*)::int from games"),12);
  for (const team of Object.values(clubs)){
    assert.equal(await one("select count(*)::int from games where home_entry_id=$1",team),3);
    assert.equal(await one("select count(*)::int from games where $1 in(home_entry_id,away_entry_id) and extract(hour from starts_at at time zone 'America/Toronto')=20",team),3);
  }
  const pay=(entry,ref,method="Cash",reverse=null)=>one("select record_league_receipt($1,$2,null,50,$3,$4,$5)",lid,entry,method,ref,reverse);
  for(const role of ["player","manager","referee","timekeeper","organization"]){
    await login(role);
    await assert.rejects(save(games),{code:"42501"});
    await assert.rejects(pay(A,"no"),{code:"42501"});
  }
  await login("finance");
  await pg.exec("begin");
  const receipt=await pay(A,"A-50");
  assert.equal(await pay(A,"A-50"),receipt);
  await pg.exec("reset role");
  const net=()=>one("select sum(cents)::int from league_receipts");
  assert.equal(cad(await net()),"$0.50");
  assert.equal(cad(960000-await net()),"$9,599.50");
  await login("finance");
  await pay(D,"D-50");
  const testPayment=await pay(B,"processor-50","Sandbox checkout");
  assert.equal(await pay(B,"processor-50","Sandbox checkout"),testPayment);
  const refund=await pay(B,"","",testPayment);
  assert.equal(await pay(B,"","",testPayment),refund);
  await pg.exec("reset role");
  assert.equal(await one("select count(*)::int from league_receipts"),4);
  assert.equal(cad(await net()),"$1.00");
  assert.equal(cad(960000-await net()),"$9,599.00");
  await pg.exec("rollback;reset role");
  // The manual rounding checks must not change the reference season.
  const people=Object.fromEntries((await q("select c.email,r.player_id from roster_contacts c join roster_memberships r on c.membership_id=r.id")).map(row=>[row.email.slice(0,3).toUpperCase(),row.player_id]));
  const collect=(entry,person,ref,reverse=null)=>one("select record_league_receipt($1,$2,$3,$4,$5,$6,$7)",lid,entry,person||null,person?20000:240000,entry===B?"Sandbox checkout":"Cash",ref,reverse);
  await login("finance");
  await collect(A,null,"A-manager");
  await collect(D,null,"D-manager");
  for(let n=1;n<=12;n++){
    const suffix=String(n).padStart(2,"0");
    if(n!==12) await collect(B,people["B"+suffix],"B"+suffix);
    if(n!==9) await collect(C,people["C"+suffix],"C"+suffix);
  }
  const verifyNet=async total=>{await pg.exec("reset role");assert.equal(await net(),total);await login("finance");};
  await verifyNet(920000);
  const b12=await collect(B,people.B12,"B12");
  assert.equal(await collect(B,people.B12,"B12"),b12);
  await verifyNet(940000);
  await collect(C,people.C09,"CASH-09");
  await verifyNet(960000);
  await pg.exec("begin");
  const reversed=await collect(B,people.B12,"B12",b12);
  assert.equal(await collect(B,people.B12,"B12",b12),reversed);
  await verifyNet(940000);
  await collect(B,people.B12,"B12-retry");
  await verifyNet(960000);
  await pg.exec("rollback;reset role");
  const registerIan=()=>one("insert into player_registrations(league_id,season_id,league_name,season_name,player_id,user_id,position) select $1,$2,'Harbour Shift','Winter 2027',id,$3,'G' from players where display_name='Ian Moss' returning id",lid,season,ids.player);
  const reg=await registerIan();
  await login("commissioner");
  const waive=seasonId=>q("select simulate_waiver($1,$2,$3)",lid,seasonId,reg);
  await assert.rejects(waive(randomUUID()));
  await waive(season);await waive(season);
  await pg.exec("reset role");
  assert.equal(await one("select count(*)::int from league_announcements where title='__GHL_WAIVER_SIGNED__'"),1);
  const seedEligibility=async()=>{
    // Isolated scoring fixture. Seed approved registrations and matching test documents
    // to exercise game operations independently from authentication and payment providers.
    await q("insert into season_settings(season_id,league_id,roster_limit,period_count,period_minutes,clock_mode,win_points,tie_points,loss_points,overtime_loss_points,billing_model,currency,team_fee_cents,player_fee_cents) values($1,$2,12,3,12,'running',2,1,0,0,'both','CAD',240000,20000)",season,lid);
    await q("insert into season_documents(id,league_id,season_id,document_type,title,version,object_path,file_name,file_size,sha256,created_by) values(gen_random_uuid(),$1,$2,'waiver','HSHL-W27-v1',1,'qa/waiver','test.pdf',8,repeat('0',64),$3)",lid,season,ids.commissioner);
    await pg.exec("update roster_memberships set status='active'; update player_registrations set status='approved';");
    await pg.exec("insert into auth.users(id,email) select gen_random_uuid(),email from roster_contacts where email<>'a01@example.com'");
    await q("insert into player_registrations(league_id,season_id,league_name,season_name,player_id,user_id,position,status) select $1,$2,'Harbour Shift','Winter 2027',r.player_id,u.id,r.position,'approved' from roster_memberships r join roster_contacts c on r.id=c.membership_id join auth.users u on u.email=c.email",lid,season);
    await pg.exec("insert into registration_document_acceptances(registration_id,league_id,user_id,player_id,document_id,document_title,document_version,document_sha256,signer_name) select r.id,r.league_id,r.user_id,r.player_id,d.id,d.title,d.version,d.sha256,p.display_name from player_registrations r join players p on p.id=r.player_id join season_documents d on d.season_id=r.season_id");
  };
  await seedEligibility();
  const rosterMap=Object.fromEntries((await q("select c.email,r.player_id from roster_contacts c join roster_memberships r on c.membership_id=r.id")).map(row=>[row.email.slice(0,3).toUpperCase(),row.player_id]));
  const gIds=(await q("select id from games order by starts_at")).map(r=>r.id);
  // C09 missed G02 before joining and sat out G03. His first game is G06.
  for(const i of [1,2]) await q("insert into game_attendance(league_id,game_id,team_entry_id,player_id,status,updated_by) values($1,$2,$3,$4,'out',$5)",lid,gIds[i],C,rosterMap.C09,ids.commissioner);
  await login("commissioner");
  const move=time=>q("select save_scheduled_game($1,$2,$3,$4,$5,$6,60,'scheduled',1,'Ice booking test')",gIds[4],lid,A,D,pad,time);
  await assert.rejects(move(games[5].startsAt),/RINK_CONFLICT/);
  await pg.exec("begin");
  await move(startInUtc("2027-01-24T18:45","America/Toronto"));
  assert.equal(await one("select count(*)::int from games"),12);
  await pg.exec("rollback;reset role");
  await assert.rejects(q("update roster_memberships set jersey_number=7 where team_entry_id=$1 and jersey_number=8",A),{code:"23505"});
  await pg.exec("set role anon");
  const publicRows=await q("select * from get_public_schedule($1)",lid);
  assert.equal(publicRows.length,12);
  assert.equal(publicRows[0].rink_name,"Pad 1");
  assert.equal(publicRows[0].time_zone,"America/Toronto");
  assert.doesNotMatch(JSON.stringify(publicRows),/@example.com|waiver|paidCents|incident/i);
  await pg.exec("reset role");
  for (const [key,role] of [["T02","timekeeper"],["R02","referee"],["R03","referee"]]){
    ids[key]=randomUUID();
    await q("insert into auth.users values($1,$2)",ids[key],key+"@example.com");
    await q("insert into league_memberships values($1,$2,$3)",lid,ids[key],role);
  }
  await login("commissioner");
  const assign=(index,slot,person,revision)=>q("select save_game_official($1,$2,$3,$4,$5,'Harbour Shift QA')",gIds[index],lid,slot,ids[person],revision);
  for(let i=0;i<12;i++){
    await assign(i,"timekeeper","timekeeper",1);
    await assign(i,"referee_1","referee",2);
    await assign(i,"referee_2","R02",3);
  }
  const confirm=(i,code)=>q("select verify_game_appearance($1,$2,$3)",gIds[i],clubs[code[0]],rosterMap[code]);
  const lineup=(i,entry,code,slot)=>one("select save_game_lineup($1,$2,$3)",gIds[i],entry,JSON.stringify([{player_id:rosterMap[code],line_assignment:slot,jersey_number:Number(code.slice(1))}]));
  await pg.exec("reset role");
  ids.B06=await one("select user_id from player_registrations where player_id=$1",rosterMap.B06);
  await q("insert into league_memberships values($1,$2,'captain')",lid,ids.B06);
  await q("update auth.users set raw_app_meta_data=$1 where id=$2",JSON.stringify({grants:[{role:"Team Manager",leagueId:lid,teamEntryId:B}]}),ids.B06);
  await login("B06");
  assert.equal(await lineup(0,B,"B07","F1_LW"),1);
  await assert.rejects(lineup(0,A,"A08","F1_LW"),{code:"42501"});
  await assert.rejects(q("select save_game_rsvp($1,$2,'attending')",gIds[0],rosterMap.A08),{code:"42501"});
  await assert.rejects(pay(B,"self"),{code:"42501"});
  await assert.rejects(confirm(0,"B06"),{code:"42501"});
  await pg.exec("reset role");
  for(const [entry,method] of [[A,"team_manager"],[B,"players"],[C,"players"],[D,"team_manager"]]){
    await q("insert into league_announcements(league_id,team_entry_id,title,message,expires_at) values($1,$2,'__TEAM_BILLING_CONFIG__',$3,'2000-01-01')",lid,entry,JSON.stringify({paymentMethod:method,teamFeeCents:240000,playerFeeCents:20000}));
  }
  // Check that an open manager session follows the server-side assignment after transfer.
  const teamAccess=async (code,active)=>{
    const uid=await one("select user_id from player_registrations where player_id=$1",rosterMap[code]);
    ids[code]=uid;
    const grants=active?[{role:"Team Manager",leagueId:lid,teamEntryId:A}]:[];
    await q("update auth.users set raw_app_meta_data=$1 where id=$2",JSON.stringify({grants}),uid);
  };
  // Record actual participation separately from RSVP. Three approved games qualify a skater.
  await login("commissioner");
  for(const [i,[,,home,,,away]] of fixtures.entries()){
    for(const team of [home,away]){
      for(let n=1;n<=12;n++){
        const code=team+String(n).padStart(2,"0");
        if((code==="D12"&&i>=4)||(code==="C09"&&i<4)||(code==="A06"&&i>=6)||(code==="B05"&&i===8)) continue;
        await confirm(i,code);
      }
    }
  }
  const event=(i,who,period,clock,assist=null,second=null,penalty=null,key=randomUUID())=>
    one("select add_game_event($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)",gIds[i],key,penalty?"penalty":"goal",clubs[who[0]],period,clock,rosterMap[who],rosterMap[assist]||null,rosterMap[second]||null,penalty);
  const finalize=async(i,decision)=>{
    await q("select submit_game_result($1,$2,'Harbour Shift game sheet')",gIds[i],decision);
    await login("commissioner");
    await q("select review_game_result($1,true,'Reviewed game sheet')",gIds[i]);
  };
  const standings=()=>q("select team_name,points::int,wins::int,goals_for::int from get_season_standings($1) order by rank",season);
  const stats=async code=>(await q("select goals::int,assists::int,penalty_minutes::int from get_season_skater_leaders($1) where player_id=$2",season,rosterMap[code]))[0];
  await login("timekeeper");
  for(const args of [["A07",1,-1],["A07",4,120],["A07",1,120,"A07"],["A07",1,120,"A02","A02"]])
    await assert.rejects(event(0,...args),{code:"22023"});
  const playOpeningGame=async()=>{
    await login("player");
    const start=()=>q("select start_league_game($1,$2)",lid,gIds[0]);
    await assert.rejects(start(),{code:"42501"});
    await login("commissioner");
    await assert.rejects(q("select start_league_game($1,$2)",randomUUID(),gIds[0]),{code:"42501"});
    await start();
    await start();
    const publicStatus=()=>one("select status from get_public_schedule($1) where game_id=$2",lid,gIds[0]);
    assert.equal(await publicStatus(),"in_progress");
    assert.equal(await one("select status='scheduled' and started_at is not null from games where id=$1",gIds[0]),true);
    await login("timekeeper");
    const eventKey=randomUUID();
    const openingGoal=()=>event(0,"A07",1,642,"A02","A08",null,eventKey);
    assert.equal(await openingGoal(),await openingGoal());
    // A second scorer with the original 0-0 view cannot submit that stale tie.
    await login("commissioner");
    await assert.rejects(q("select submit_game_result($1,'tie','Stale score')",gIds[0]),/RESULT_DECISION_SCORE_MISMATCH/);
    assert.equal(await one("select home_score from get_public_live_game($1)",gIds[0]),1);
    assert.equal(await one("select count(*)::int from game_events where game_id=$1",gIds[0]),1);
    await login("timekeeper");
    await event(0,"B08",1,255,"B06");
    await event(0,"B03",2,550,null,null,2);
    await event(0,"A07",2,512,"A02");
    await event(0,"A06",2,120);
    await event(0,"B09",3,380,"B08");
    await event(0,"A08",3,38,"A07");
    await q("select record_goalie_stint($1,$2,$3,1,720,3,0,false,22,2,'W')",gIds[0],A,rosterMap.A01);
    await q("select record_goalie_stint($1,$2,$3,1,720,3,0,false,26,4,'L')",gIds[0],B,rosterMap.B01);
    const stars=["A07","A02","B08"].map((code,i)=>({star_number:i+1,player_id:rosterMap[code],team_entry_id:clubs[code[0]]}));
    await q("select set_game_stars($1,$2)",gIds[0],JSON.stringify(stars));
    const shots=await one("select get_game_shots_summary($1)",gIds[0]);
    assert.deepEqual(shots.goalies.map(r=>r.saves).sort(),[20,22]);
    await q("select submit_game_result($1,'regulation',null)",gIds[0]);
    await assert.rejects(q("select review_game_result($1,true,'Cannot self approve')",gIds[0]),{code:"42501"});
    await login("commissioner");
    await assert.rejects(start(),/GAME_NOT_EDITABLE/);
    assert.equal(await publicStatus(),"pending");
    await q("select review_game_result($1,true,'Reviewed opening game')",gIds[0]);
    await assert.rejects(start(),/GAME_NOT_EDITABLE/);
    await assert.rejects(event(0,"A07",3,10),/GAME_RESULT_LOCKED/);
    await pg.exec("reset role;set role anon");
    assert.equal(await publicStatus(),"final");
    assert.equal(await one("select status from get_public_live_game($1)",gIds[0]),"final");
    assert.deepEqual((await q("select player_id from get_game_stars($1)",gIds[0])).map(r=>r.player_id),stars.map(r=>r.player_id));
    await login("commissioner");
    const board=await one("select get_live_scoreboard($1)",gIds[0]);
    assert.deepEqual([board.home_score,board.away_score],[4,2]);
    const periods=await q("select count(*) filter(where team_entry_id=$2)::int as home,count(*) filter(where team_entry_id=$3)::int as away from game_events where game_id=$1 and event_kind='goal' group by period order by period",gIds[0],A,B);
    assert.deepEqual(periods,[{home:1,away:1},{home:2,away:0},{home:1,away:1}]);
    assert.deepEqual(await stats("A07"),{goals:2,assists:1,penalty_minutes:0});
    assert.equal((await stats("A02")).assists,2);
    assert.equal((await stats("B03")).penalty_minutes,2);
  };
  await playOpeningGame();
  for(let i=1;i<12;i++){
    if(i===4){
      for(let j=4;j<12;j++) await assign(j,"timekeeper","T02",4);
      await login("timekeeper");
      await assert.rejects(event(4,"A07",1,600,"A02"),{code:"42501"});
      await login("commissioner");
      assert.equal(await one("select count(*)::int from game_events where recorded_by=$1",ids.timekeeper),19); // 17 goals, one penalty and one corrected event
    }
    if(i===5){
      await pg.exec("reset role");
      await teamAccess("A06",true);
      await login("A06");
      assert.equal(await one("select can_manage_team_entry($1)",A),true);
      await pg.exec("reset role");
      await teamAccess("A06",false);
      await teamAccess("A02",true);
      await pg.exec("set role authenticated");
      assert.equal(await one("select can_manage_team_entry($1)",A),false);
      await assert.rejects(lineup(7,A,"A07","F1_LW"),{code:"42501"});
      await login("A02");
      assert.equal(await lineup(7,A,"A07","F1_LW"),1);
      await assert.rejects(lineup(7,B,"B07","F1_LW"),{code:"42501"});
      await login("commissioner");
    }
    if(i===7){
      await assign(7,"referee_2","R03",5);
      assert.deepEqual((await q("select user_id from game_officials o join games g on g.id=o.game_id where slot='referee_2' order by starts_at limit 3 offset 6")).map(r=>r.user_id),[ids.R02,ids.R03,ids.R02]);
    }
    if(i===8){
      const incident=await one("select record_disciplinary_incident($1,$2,$3,$4,'QA incident',1,0,$5,'Private note')",lid,season,rosterMap.B05,B,gIds[7]);
      assert.equal(await one("select notes from list_league_discipline($1) where incident_id=$2",lid,incident),"Private note");
      await assert.rejects(lineup(8,B,"B05","D1_LD"),/SUSPENDED/);
      await assert.rejects(confirm(8,"B05"),/SUSPENDED/);
      await assert.rejects(event(8,"B05",1,600),/SUSPENDED/);
      await login("player");
      assert.equal(await one("select count(*)::int from disciplinary_incidents"),0);
      assert.equal(await one("select notes from list_league_discipline($1)",lid),null);
      await pg.exec("reset role;set role anon");
      await q("select set_config('request.jwt.claim.sub','',false)");
      await assert.rejects(q("select notes from disciplinary_incidents"),{code:"42501"});
      assert.equal(await one("select notes from list_league_discipline($1)",lid),null);
      await login("commissioner");
      const weather=(status,time)=>q("select save_scheduled_game($1,$2,$3,$4,$5,$6,60,$7,(select revision from games where id=$1),'Weather')",gIds[8],lid,C,B,pad,time,status);
      await weather("cancelled",games[8].startsAt);
      assert.equal(await one("select is_player_suspended($1)",rosterMap.B05),true);
      await weather("scheduled",startInUtc("2027-02-14T18:45","America/Toronto"));
      await assert.rejects(confirm(8,"B05"),/SUSPENDED/);
    }
    if(i===9){
      await pg.exec("begin");
      await q("select reopen_game_result($1,'Recheck G09 suspension')",gIds[8]);
      assert.equal(await one("select is_player_suspended($1)",rosterMap.B05),true);
      await pg.exec("rollback");
    }
    if(i===10){
      assert.equal(await one("select is_player_suspended($1)",rosterMap.B05),false);
      assert.equal(await one("select games_served from disciplinary_incidents where player_id=$1",rosterMap.B05),1);
      await confirm(10,"B05");
    }
    await login(i<4?"timekeeper":"T02");
    const [,,home,x,y,away]=fixtures[i];
    for(const [club,count,offset] of [[home,Number(x),0],[away,Number(y),60]]){
      for(let n=0;n<count;n++) await event(i,club+String(7+n).padStart(2,"0"),[1,2,3,3,3][n],[600,600,600,360,120][n]-offset,club+"02");
    }
    if(i===1){
      const mistake=await event(i,"D08",2,540,"D02");
      await finalize(i,"regulation");
      assert.equal((await standings()).find(r=>r.team_name==="Dock Saints").points,2);
      assert.equal((await stats("D08")).goals,1);
      assert.equal((await stats("D02")).assists,2);
      await q("select reopen_game_result($1,'duplicate goal')",gIds[i]);
      await q("select void_game_event($1,'duplicate goal')",mistake);
      await login("timekeeper");
    }
    await finalize(i,x===y?"tie":"regulation");
    if(i===1){
      assert.equal((await standings()).find(r=>r.team_name==="Dock Saints").points,1);
      assert.equal((await stats("D08")).goals,0);
      assert.equal((await stats("D02")).assists,1);
      assert.equal(await one("select count(*)::int from game_results where game_id=$1 and status='approved'",gIds[1]),1);
      assert.deepEqual(await q("select (new_result->>'away_score')::int as score from game_result_audit where game_id=$1 and action='approved' and actor_id=$2 and changed_at is not null order by changed_at",gIds[1],ids.commissioner),[{score:2},{score:1}]);
    }
  }
  assert.deepEqual(await stats("A07"),{goals:7,assists:1,penalty_minutes:0});
  assert.equal((await stats("A02")).assists,18);
  assert.equal((await stats("C09")).goals,0);
  assert.equal(await one("select games_played::int from get_season_skater_leaders($1) where player_id=$2",season,rosterMap.C09),4);
  const table=await standings();
  assert.deepEqual(table.map(r=>[r.team_name,r.points,r.wins]),[["Anchor Kings",9,4],["Boiler Room",6,3],["Dock Saints",6,2],["Canal Dogs",3,1]]);
  assert.equal(table.reduce((sum,r)=>sum+r.goals_for,0),54);
  const bracket=await one("select generate_playoff_bracket($1,'Harbour Cup','single_elimination',4)",div);
  const series=await one("select series from get_playoff_bracket($1)",bracket);
  assert.equal(series.length,3);
  assert.deepEqual(series.filter(r=>r.round_number===1).map(r=>[r.high_seed_entry_id,r.low_seed_entry_id]),[[A,C],[B,D]]);
  const schedulePlayoff=async(i,home,away,time)=>{
    await login("commissioner");
    const startsAt=startInUtc(time,"America/Toronto");
    assert.equal(await save([{...games[0],homeEntryId:home,awayEntryId:away,stage:"playoffs",startsAt}]),1);
    gIds[i]=await one("select id from games where competition_stage='playoffs' and starts_at=$1",startsAt);
    await q("insert into playoff_series_games(series_id,game_id,game_number) values($1,$2,1)",series[i-12].id,gIds[i]);
    await assign(i,"timekeeper","T02",1);
    await assign(i,"referee_1","referee",2);
    await assign(i,"referee_2","R02",3);
    await login("T02");
  };
  // Commissioners update the series via the same table and advancement RPC as the playoff form.
  const reportSeries=async i=>{
    const id=series[i-12].id;
    const result=(await q("select * from game_results where game_id=$1 and status='approved'",gIds[i]))[0];
    assert.notEqual(result.home_score,result.away_score);
    const winner=result.home_score>result.away_score?result.home_entry_id:result.away_entry_id;
    const high=await one("select high_seed_entry_id from playoff_series where id=$1",id);
    await q("select save_playoff_series($1,$2,$3,$4)",id,Number(winner===high),Number(winner!==high),winner);
    return winner;
  };
  await schedulePlayoff(12,A,C,"2027-02-21T20:00");
  for(const team of ["A","C"]){
    await event(12,team+"07",1,team==="A"?600:540,team+"02");
    if(team==="A") await assert.rejects(event(12,"C09",4,198,"C02"),/OVERTIME_REQUIRES_TIE/);
    await event(12,team+"08",2,team==="A"?600:540,team+"02");
  }
  await t.test("Case 22 | tied playoff results cannot reach approval",async()=>{
    await assert.rejects(q("select submit_game_result($1,'tie','Playoff tie check')",gIds[12]),/PLAYOFF_TIE/);
    await assert.rejects(q("select submit_game_result($1,'regulation',null)",gIds[12]),/RESULT_DECISION_SCORE_MISMATCH/);
    assert.equal(await one("select count(*)::int from game_results where game_id=$1",gIds[12]),0);
    assert.equal(await one("select high_seed_entry_id from playoff_series where id=$1",series[2].id),null);
  });
  await t.test("Case 10 | sudden death stops after one goal and permits a safe retry",async()=>{
    await assert.rejects(event(12,"C09",4,301,"C02"),/INVALID_GAME_EVENT/);
    await assert.rejects(event(12,"C09",5,198,"C02"),/INVALID_GAME_EVENT/);
    const key=randomUUID();
    const winner=()=>event(12,"C09",4,198,"C02",null,null,key);
    assert.equal(await winner(),await winner());
    await assert.rejects(event(12,"A09",4,99,"A02"),/OVERTIME_COMPLETE/);
    await assert.rejects(q("select submit_game_result($1,'regulation',null)",gIds[12]),/INVALID_OVERTIME_RESULT/);
  });
  await finalize(12,"overtime");
  assert.equal(await reportSeries(12),C);
  assert.equal((await stats("C09")).goals,0);
  for(const [i,away,when,goals,against] of [[13,"D","2027-02-21T21:15",4,1],[14,"C","2027-02-28T20:00",3,2]]){
    await schedulePlayoff(i,B,clubs[away],when);
    if(i===13){
      await login("commissioner");
      await q("select save_game_rsvp($1,$2,'attending')",gIds[4],rosterMap.D12);
      const eligible=()=>one("select eligible from list_game_score_roster($1) where player_id=$2",gIds[13],rosterMap.D12);
      assert.equal(await eligible(),false);
      assert.equal(await one("select games_played::int from get_season_skater_leaders($1) where player_id=$2",season,rosterMap.D12),2);
      await assert.rejects(confirm(13,"D12"),/THREE_APPEARANCES_REQUIRED/);
      await assert.rejects(lineup(13,D,"D12","F1_LW"),/THREE_APPEARANCES_REQUIRED/);
      await assert.rejects(event(13,"D12",1,590),/THREE_APPEARANCES_REQUIRED/);
      await pg.exec("begin");
      await confirm(4,"D12");
      assert.equal(await eligible(),true);
      await confirm(13,"D12");
      await pg.exec("rollback");
      assert.equal(await eligible(),false);
      await pg.exec("begin");
      await login("finance");
      await collect(B,people.B12,"B12",b12);
      await login("commissioner");
      await assert.rejects(confirm(13,"B12"),/FEES_OUTSTANDING/);
      await pg.exec("rollback;begin;reset role");
      await q("delete from registration_document_acceptances where player_id=$1",rosterMap.B12);
      await login("commissioner");
      await assert.rejects(confirm(13,"B12"),/REGISTRATION_OR_WAIVER_REQUIRED/);
      await pg.exec("rollback");
      assert.equal(await one("select count(*)::int from list_game_score_roster($1) where team_entry_id=$2 and eligible",gIds[13],D),11);
      await login("T02");
    }
    if(i===14){
      const current=(await one("select series from get_playoff_bracket($1)",bracket))[2];
      assert.deepEqual([current.high_seed_entry_id,current.high_seed_rank,current.low_seed_entry_id,current.low_seed_rank],[B,2,C,4]);
    }
    for(let n=0;n<goals;n++){
      if(i===14 && n===2){
        await login("commissioner");
        await assert.rejects(q("update playoff_series set winner_entry_id=$1 where id=$2",A,series[0].id),{code:"42501"});
        await assert.rejects(q("select save_playoff_series($1,1,0,$2)",series[0].id,A),/COMMISSIONER_REVIEW_REQUIRED/);
        await assert.rejects(q("select save_playoff_series($1,1,0,$2,'Reviewed semifinal correction')",series[0].id,A),/REVIEW_GAME_SHEET_FIRST/);
        assert.equal(await one("select winner_entry_id from playoff_series where id=$1",series[0].id),C);
        await login("T02");
        // On a copy, correct SF1 and independently review the result. A late
        // winner change still requires the commissioner's bracket review.
        await pg.exec("begin");
        await login("commissioner");
        await q("select reopen_game_result($1,'Review SF1 winner')",gIds[12]);
        const ot=await one("select id from game_events where game_id=$1 and period=4",gIds[12]);
        await q("select void_game_event($1,'Incorrect team')",ot);
        await login("T02");
        await event(12,"A09",4,198,"A02");
        await finalize(12,"overtime");
        await q("select save_playoff_series($1,1,0,$2,'Reviewed corrected SF1 sheet')",series[0].id,A);
        assert.equal(await one("select high_seed_entry_id from playoff_series where id=$1",series[2].id),A);
        assert.equal(await one("select reviewer from playoff_correction_reviews where series_id=$1",series[0].id),ids.commissioner);
        await pg.exec("rollback");
        const shootout=(home,away)=>q("select submit_shootout_result($1,$2,$3,'Shootout variation')",gIds[i],home,away);
        await assert.rejects(shootout("10","01"),/INVALID_SHOOTOUT/);
        await assert.rejects(shootout("110","011"),/SHOOTOUT_UNDECIDED/);
        await assert.rejects(shootout("1101","0100"),/INVALID_SHOOTOUT/);
        await pg.exec("begin");
        await shootout("1000","1001");
        assert.equal(await one("select away_score from game_results where game_id=$1",gIds[i]),3);
        await pg.exec("rollback;begin");
        await shootout("110","010");
        await login("commissioner");
        await q("select review_game_result($1,true,'Reviewed shootout')",gIds[i]);
        assert.deepEqual(await q("select home_score,away_score,decision from get_public_schedule($1) where game_id=$2",lid,gIds[i]),[{home_score:3,away_score:2,decision:"shootout"}]);
        assert.equal(await one("select home_score from get_public_live_game($1)",gIds[i]),3);
        assert.equal((await one("select get_live_scoreboard($1)",gIds[i])).home_score,3);
        assert.equal(await one("select count(*)::int from game_events where game_id=$1 and event_kind='goal'",gIds[i]),4);
        assert.deepEqual(await standings(),table);
        await pg.exec("rollback");
      }
      const suffix=String(n+7).padStart(2,"0");
      await event(i,"B"+suffix,[1,2,3,3][n],[600,600,600,360][n],"B02");
      if(n<against) await event(i,away+suffix,n+1,540,away+"02");
    }
    await finalize(i,"regulation");
    assert.equal(await reportSeries(i),B);
  }
  const final=(await one("select series from get_playoff_bracket($1)",bracket))[2];
  assert.deepEqual(new Set([final.high_seed_entry_id,final.low_seed_entry_id]),new Set([B,C]));
  assert.equal(final.winner_name,"Boiler Room");
  assert.equal(await one("select status from get_playoff_bracket($1)",bracket),"completed");
  assert.deepEqual(await standings(),table);
  assert.deepEqual(await q("select home_score,away_score,decision from get_public_schedule($1) order by starts_at offset 12",lid),[
    {home_score:2,away_score:3,decision:"overtime"},{home_score:4,away_score:1,decision:"regulation"},{home_score:3,away_score:2,decision:"regulation"}
  ]);
  assert.equal(await one("select count(*)::int from game_results where status='approved'"),15);
  assert.equal(await one("select sum(home_score+away_score)::int from game_results where status='approved'"),69);
  const shifts=await q("select user_id,count(*)::int as n from game_officials group by user_id");
  const count=id=>shifts.find(row=>row.user_id===ids[id])?.n||0;
  assert.deepEqual(["referee","R02","R03","timekeeper","T02"].map(count),[15,14,1,4,11]);
  const expenses=15*300+42*(count("referee")+count("R02")+count("R03"))+25*(count("timekeeper")+count("T02"));
  await pg.exec("reset role");
  assert.equal(expenses,6135);
  assert.equal((await net())/100-expenses,3465);
  await pg.exec("reset role");
  const restored=new PGlite({loadDataDir:snapshot});
  t.after(()=>restored.close());
  assert.equal((await restored.query("select count(*)::int n from roster_memberships")).rows[0].n,47);
  assert.equal((await restored.query("select count(*)::int n from games")).rows[0].n,0);
  assert.equal((await restored.query("select count(*)::int n from game_results")).rows[0].n,0);
  await restored.exec("set role authenticated");
  await restored.query("select set_config('request.jwt.claim.sub',$1,false)",[ids.commissioner]);
  await restored.query("select create_venue($1,'Breakwater Centre','Hamilton','America/Toronto','Pad 1')",[lid]);
  const newPad=(await restored.query("select id from rinks where league_id=$1",[lid])).rows[0].id;
  await restored.query("select import_admin_games($1,$2)",[lid,JSON.stringify([{...games[0],rinkId:newPad}])]);
  const replay=(await restored.query("select * from get_public_schedule($1)",[lid])).rows;
  assert.equal(replay.length,1);
  assert.equal(replay[0].home_team_name,"Anchor Kings");
  assert.equal(replay[0].away_team_name,"Boiler Room");
  pg=restored;
  await pg.exec("reset role");
  assert.deepEqual((await counts()).map(r=>r.n),[12,12,11,12]);
  await registerIan();
  await seedEligibility();
  gIds[0]=await one("select id from games");
  await login("commissioner");
  await assign(0,"timekeeper","timekeeper",1);
  await login("timekeeper");
  await playOpeningGame();
});
