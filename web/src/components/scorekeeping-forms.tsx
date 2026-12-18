"use client";
import {useActionState,useState} from "react";
import {addGameEvent,voidGameEvent,verifyAppearance} from "@/app/(portal)/schedule/score-actions";
import {reopenGameResult,reviewGameResult,submitGameResult} from "@/app/(portal)/schedule/result-actions";
import {enqueueEvent} from "@/lib/offline-sync";
import type {GameScoreRosterMember} from "@/lib/game-event-schema";

const initial={error:false,message:""};

export function GameEventForm({gameId,clientEventId,homeEntryId,awayEntryId,periodCount,periodMinutes,roster,playoffs=false}:{playoffs?:boolean;gameId:string;clientEventId:string;homeEntryId:string;awayEntryId:string;periodCount:number;periodMinutes:number;roster:GameScoreRosterMember[]}){
 const [state,action,pending]=useActionState(addGameEvent,initial);
 const [period,setPeriod]=useState(1);
 const [team,setTeam]=useState(homeEntryId);
 const [kind,setKind]=useState("goal");
 const [scorer,setScorer]=useState("");
 const [assistOne,setAssistOne]=useState("");
 const [offlineMsg,setOfflineMsg]=useState("");
 const teamRoster=roster.filter(p=>p.team_entry_id===team);
 const eligibleRoster=teamRoster.filter(p=>p.eligible);
 const optionLabel=(p:GameScoreRosterMember)=>`${p.jersey_number===null?"":`#${p.jersey_number} `}${p.display_name} (${p.position})${p.eligible?"":` — INELIGIBLE: ${p.eligibility_reason}`}`;

 const handleSubmit=(e:React.FormEvent<HTMLFormElement>)=>{
  if(typeof navigator!=="undefined"&&!navigator.onLine){
   e.preventDefault();
   const form=new FormData(e.currentTarget);
   enqueueEvent({
    client_event_id:clientEventId,
    game_id:gameId,
    event_kind:form.get("event_kind") as "goal"|"penalty",
    team_entry_id:form.get("team_entry_id") as string,
    period:form.get("period") as string,
    clock_remaining:form.get("clock_remaining") as string,
    player_id:form.get("player_id") as string,
    assist_one_id:(form.get("assist_one_id") as string)||"",
    assist_two_id:(form.get("assist_two_id") as string)||"",
    penalty_minutes:(form.get("penalty_minutes") as string)||"",
    queued_at:new Date().toISOString(),
    status:"pending",
   });
   setOfflineMsg("Rink offline: Event saved locally to browser outbox. It will sync automatically when connected.");
   setScorer("");
   setAssistOne("");
  }
 };

 return <form action={action} onSubmit={handleSubmit} className="panel form-stack">
  <h2>Record game event</h2>
  {offlineMsg&&<p className="notice" role="status">{offlineMsg}</p>}
  <input type="hidden" name="game_id" value={gameId}/>
  <input type="hidden" name="client_event_id" value={clientEventId}/>
  <div className="settings-grid">
   <label>Event<select name="event_kind" value={kind} onChange={e=>setKind(e.target.value)}><option value="goal">Goal</option><option value="penalty">Penalty</option></select></label>
   <label>Team<select name="team_entry_id" required value={team} onChange={e=>{setTeam(e.target.value);setScorer("");setAssistOne("");}}><option value={homeEntryId}>Home</option><option value={awayEntryId}>Away</option></select></label>
   <label>Period<select name="period" required value={period} onChange={e=>setPeriod(Number(e.target.value))}>{Array.from({length:periodCount},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}{playoffs&&periodCount<10&&<option value={periodCount+1}>Overtime · 5 minutes, 3-on-3</option>}</select></label>
   <label>Time remaining<input name="clock_remaining" key={period} required defaultValue={`${String(period>periodCount?5:periodMinutes).padStart(2,"0")}:00`} pattern="\d{1,2}:[0-5]\d" placeholder="MM:SS"/></label>
   <label>Player<select name="player_id" required value={scorer} onChange={e=>{setScorer(e.target.value);setAssistOne("");}}><option value="" disabled>Select player</option>{teamRoster.map(p=><option key={p.player_id} value={p.player_id} disabled={!p.eligible}>{optionLabel(p)}</option>)}</select></label>
   {kind==="goal"?<><label>Assist 1<select name="assist_one_id" value={assistOne} onChange={e=>setAssistOne(e.target.value)}><option value="">None</option>{teamRoster.filter(p=>p.player_id!==scorer).map(p=><option key={p.player_id} value={p.player_id} disabled={!p.eligible}>{p.eligible?p.display_name:`${p.display_name} — INELIGIBLE: ${p.eligibility_reason}`}</option>)}</select></label>
   <label>Assist 2<select key={team+scorer+assistOne} name="assist_two_id" defaultValue=""><option value="">None</option>{teamRoster.filter(p=>p.player_id!==scorer&&p.player_id!==assistOne).map(p=><option key={p.player_id} value={p.player_id} disabled={!p.eligible}>{p.eligible?p.display_name:`${p.display_name} — INELIGIBLE: ${p.eligibility_reason}`}</option>)}</select></label><input type="hidden" name="penalty_minutes" value=""/></>:<><input type="hidden" name="assist_one_id" value=""/><input type="hidden" name="assist_two_id" value=""/><label>Penalty minutes<select name="penalty_minutes" defaultValue="2">{[2,4,5,10].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></label></>}
  </div>
  <p className="field-help">Only eligible players can be selected. A commissioner may grant a documented override. Saved events appear in the game log below.</p>
  <button className="primary" disabled={pending||!eligibleRoster.length}>{pending?"Saving…":"Save event"}</button>
  <p role="status" className={"form-message"+(state.error?" error":"")}>{state.message}</p>
 </form>;
}

export function VoidGameEventForm({gameId,eventId}:{gameId:string;eventId:string}){
 const [state,action,pending]=useActionState(voidGameEvent,initial);
 return <form action={action} style={{ display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap" }}>
  <input type="hidden" name="event_id" value={eventId}/>
  <input type="hidden" name="game_id" value={gameId}/>
  <input name="reason" required minLength={3} maxLength={500} placeholder="Reason to void..." style={{ width: "160px", padding: "6px 10px", fontSize: "12px" }} />
  <button type="submit" style={{ minHeight: "32px", padding: "4px 10px", fontSize: "11px", background: "#381a1a", borderColor: "#7a2b2b", color: "#ffb0b0", borderRadius: "6px" }} disabled={pending}>
   {pending?"…":"Void"}
  </button>
  {state.error&&<span style={{ color: "#ffb0b0", fontSize: "11px" }}>{state.message}</span>}
 </form>;
}

export function AppearanceForm({gameId,player}:{gameId:string;player:GameScoreRosterMember}){
 const [state,action,pending]=useActionState(verifyAppearance,initial);
 return <form action={action}>
   <input name="game_id" type="hidden" value={gameId}/>
   <input name="entry_id" type="hidden" value={player.team_entry_id}/>
   <input name="player_id" type="hidden" value={player.player_id}/>
   <button disabled={pending} type="submit">{pending?"Saving…":"Verify appearance"}</button>
   {state.message&&<span role="status">{state.message}</span>}
 </form>;
}

function ShootoutRounds(){
 const [rounds,setRounds]=useState(3);
 return <fieldset className="form-stack">
   <legend>Shootout</legend>
   <p>Record three attempts per team. If tied, add one pair at a time until a team wins.</p>
   {Array.from({length:rounds},(_,i)=><div key={i} className="settings-grid">
     {["Home","Away"].map(side=><label key={side}>{side} attempt {i+1}
       <select name={side.toLowerCase()+"_attempt"} required defaultValue="">
         <option value="" disabled>Choose result</option><option value="1">Goal</option><option value="0">Miss or save</option>
       </select>
     </label>)}
   </div>)}
   <div>
     <button type="button" onClick={()=>setRounds(rounds+1)}>Add paired round</button>
     {rounds>3&&<button type="button" onClick={()=>setRounds(rounds-1)}>Remove last round</button>}
   </div>
 </fieldset>;
}

export function SubmitGameResultForm({gameId,correction,playoffs=false}:{gameId:string;correction:boolean;playoffs?:boolean}){
 const [state,action,pending]=useActionState(submitGameResult,initial);
 const [decision,setDecision]=useState("regulation");
 return <form action={action} className="panel form-stack">
  <h2>{correction?"Resubmit corrected result":"Submit final result"}</h2>
  <input type="hidden" name="game_id" value={gameId}/>
  {correction&&<label>Correction reason<input name="reason" required minLength={3} maxLength={500}/></label>}
  {!correction&&<input type="hidden" name="reason" value=""/>}
  <label>Game outcome<select name="decision" value={decision} onChange={event=>setDecision(event.target.value)}>
   <option value="regulation">Regulation decision</option><option value="overtime">Overtime decision</option>
   <option value="shootout">Shootout decision</option>{!playoffs&&<option value="tie">Tied game</option>}
  </select></label>
  {decision==="shootout"&&<ShootoutRounds/>}
  <p className="field-help">The score and penalty totals are calculated from the game log. A referee or another commissioner must review this result before the result becomes official.</p>
  <button className="primary" disabled={pending}>{pending?"Submitting…":"Submit result for review"}</button>
  <p role="status" className={"form-message"+(state.error?" error":"")}>{state.message}</p>
 </form>;
}

export function ReviewGameResultForm({gameId}:{gameId:string}){
 const [state,action,pending]=useActionState(reviewGameResult,initial);
 return <form action={action} className="panel form-stack">
  <h2>Review final result</h2>
  <input type="hidden" name="game_id" value={gameId}/>
  <label>Review reason<input name="reason" required minLength={3} maxLength={500}/></label>
  <div className="settings-grid"><button className="primary" name="decision" value="approve" disabled={pending}>{pending?"Saving…":"Approve result"}</button>
   <button name="decision" value="correction" disabled={pending}>Return for correction</button></div>
  <p className="field-help">Approval makes the result official. Return it for correction to unlock the game log.</p>
  <p role="status" className={"form-message"+(state.error?" error":"")}>{state.message}</p>
 </form>;
}

export function ReopenGameResultForm({gameId}:{gameId:string}){
 const [state,action,pending]=useActionState(reopenGameResult,initial);
 return <form action={action} className="panel form-stack">
  <h2>Correct approved result</h2>
  <input type="hidden" name="game_id" value={gameId}/>
  <label>Correction reason<input name="reason" required minLength={3} maxLength={500}/></label>
  <p className="field-help">Reopening unlocks the game sheet. The corrected result requires independent approval.</p>
  <button disabled={pending}>{pending?"Reopening…":"Reopen result for correction"}</button>
  <p role="status" className={"form-message"+(state.error?" error":"")}>{state.message}</p>
 </form>;
}
