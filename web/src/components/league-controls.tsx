"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {addRinkAction,recordPaymentAction} from "@/app/(portal)/admin/league/[leagueId]/admin-actions";
import {cad} from "@/lib/admin-import";
import type {Venue} from "@/lib/schedule-schema";

export function ArenaForm({leagueId,venues}:{leagueId:string;venues:Venue[]}) {
  const [venue,select] = useState("");
  const [message,show] = useState("");
  const [pending,wait] = useState(false);
  const router=useRouter();
  return <form className="league-fields" onSubmit={async e=>{
    e.preventDefault();
    const form=e.currentTarget;
    wait(true);
    try {
      const result=await addRinkAction(leagueId,new FormData(form));
      show(result.message);
      if(result.success){form.reset();select("");router.refresh();}
    } finally {wait(false);}
  }}>
    <label>Arena<select name="venue_id" value={venue} onChange={e=>select(e.target.value)}>
      <option value="">New arena</option>
      {venues.map(v=><option key={v.id} value={v.id}>{v.name}</option>)}
    </select></label>
    {!venue && <>
      <label>Arena name<input name="name" required minLength={2}/></label>
      <label>Address<input name="address"/></label>
      <label>Time zone<input name="time_zone" defaultValue="America/Toronto" required/></label>
    </>}
    <label>Rink name<input name="rink_name" required/></label>
    <button className="button primary" disabled={pending}>Create rink</button>
    <span role="status">{message}</span>
  </form>;
}

export type Receipt={id:string;team_entry_id:string;player_id:string|null;cents:number;method:string;recorded_at:string;reference:string;actor_id:string;reversal_of:string|null};

export function PaymentHistory({league,entry,player=null,receipts,sandbox}:{league:string;entry:string;player?:string|null;receipts:Receipt[];sandbox:boolean}) {
  const [message,show]=useState("");
  const [pending,wait]=useState(false);
  const [method,setMethod]=useState("Cash");
  const router=useRouter();
  const history=receipts.filter(r=>r.team_entry_id===entry && r.player_id===player);
  async function submit(data:FormData) {
    wait(true);
    try {
      const result=await recordPaymentAction(league,entry,player,data);
      show(result.message);
      if(result.success) router.refresh();
    } finally {wait(false);}
  }
  return <details className="payments">
    <summary>Record payment</summary>
    <p>{sandbox ? "Test mode. No live charges." : "Records a manual payment. No card will be charged."}</p>
    <div className="league-fields">
      <label>Amount (CAD)<input data-amount type="number" step="0.01" min="0.01"/></label>
      <label>Method<select value={method} onChange={e=>setMethod(e.target.value)}>
        {["Cash","Cheque","Interac",...(sandbox?["Sandbox checkout"]:[])].map(m=><option key={m}>{m}</option>)}
      </select></label>
      <label>Reference<input data-reference maxLength={120}/></label>
      <button type="button" className="button" disabled={pending} onClick={e=>{
        const box=e.currentTarget.parentElement!;
        const amount=box.querySelector<HTMLInputElement>("[data-amount]")!;
        const ref=box.querySelector<HTMLInputElement>("[data-reference]")!;
        if(!amount.value || !amount.reportValidity() || !ref.value.trim()) return show("Enter a positive amount and reference.");
        const data=new FormData();
        data.set("amount",amount.value);data.set("reference",ref.value);data.set("method",method);
        void submit(data);
      }}>{method==="Sandbox checkout"?"Simulate payment":"Record payment"}</button>
    </div>
    <p role="status">{message}</p>
    <h4>Payment history</h4>
    {history.map(r=><div key={r.id}>
      <strong>{cad(r.cents)} · {r.method}</strong> {new Date(r.recorded_at).toLocaleString()}
      <div>Reference {r.reference} · Operator {r.actor_id}</div>
      {r.cents>0 && !history.some(other=>other.reversal_of===r.id) &&
        <button type="button" disabled={pending} onClick={()=>{
          if (!window.confirm("Reverse "+cad(r.cents)+" for "+r.reference+"?")) return;
          const data=new FormData();data.set("reverse",r.id);void submit(data);
        }}>Reverse payment</button>}
    </div>)}
  </details>;
}
