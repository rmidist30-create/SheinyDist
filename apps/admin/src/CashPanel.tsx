import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type CashRow={id:string;courier_id:string;shipment_id:string|null;transaction_type:"collection"|"remittance";amount:number;payment_method:string;status:"pending"|"confirmed"|"rejected";notes:string|null;recorded_at:string;confirmed_by:string|null;confirmed_at:string|null};
type Profile={id:string;full_name:string|null;phone:string|null};
type Shipment={id:string;tracking_code:string};
const typeLabel={collection:"Encaissement client",remittance:"Remise de fonds"};
const statusLabel={pending:"En attente",confirmed:"Confirmé",rejected:"Refusé"};
export default function CashPanel(){
 const [rows,setRows]=useState<CashRow[]>([]);
 const [couriers,setCouriers]=useState<Profile[]>([]);
 const [shipments,setShipments]=useState<Shipment[]>([]);
 const [filter,setFilter]=useState("all");
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [cash,people,parcels]=await Promise.all([
   supabase.from("cash_transactions").select("*").order("recorded_at",{ascending:false}),
   supabase.from("profiles").select("id,full_name,phone").eq("role","courier"),
   supabase.from("shipments").select("id,tracking_code")
  ]);
  if(cash.error)setError(cash.error.message);else setRows((cash.data??[]) as CashRow[]);
  if(people.error)setError(current=>current||people.error.message);else setCouriers((people.data??[]) as Profile[]);
  if(parcels.error)setError(current=>current||parcels.error.message);else setShipments((parcels.data??[]) as Shipment[]);
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const visible=rows.filter(row=>filter==="all"||row.status===filter);
 const totals=useMemo(()=>({
  pending:rows.filter(r=>r.status==="pending").reduce((s,r)=>s+Number(r.amount),0),
  collections:rows.filter(r=>r.transaction_type==="collection"&&r.status==="confirmed").reduce((s,r)=>s+Number(r.amount),0),
  remittances:rows.filter(r=>r.transaction_type==="remittance"&&r.status==="confirmed").reduce((s,r)=>s+Number(r.amount),0)
 }),[rows]);
 const review=async(row:CashRow,status:"confirmed"|"rejected")=>{
  let reason=row.notes;
  if(status==="rejected"){const input=window.prompt("Motif du refus (facultatif) :");if(input===null)return;reason=input.trim()||row.notes;}
  const {data:userData}=await supabase.auth.getUser();
  setError("");setMessage("");
  const {error}=await supabase.from("cash_transactions").update({status,confirmed_by:userData.user?.id,confirmed_at:new Date().toISOString(),notes:reason}).eq("id",row.id);
  if(error)setError("Validation impossible : "+error.message);
  else {setMessage(status==="confirmed"?"Opération confirmée.":"Opération refusée.");await load();}
 };
 return <section className="cash-panel">
  <div className="list-toolbar"><div><h2>Encaissements et remises de fonds</h2><p className="muted">Suivi de l'argent collecté par les livreurs et remis à l'administration.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>{loading?"Actualisation…":"Actualiser"}</button></div>
  <div className="cash-stats"><article><span>À vérifier</span><strong>{totals.pending.toFixed(2)} MAD</strong></article><article><span>Encaissements confirmés</span><strong>{totals.collections.toFixed(2)} MAD</strong></article><article><span>Remises confirmées</span><strong>{totals.remittances.toFixed(2)} MAD</strong></article></div>
  {error&&<p className="error notice">{error}</p>}{message&&<p className="success notice">{message}</p>}
  <div className="cash-filter"><label>Filtrer<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Toutes les opérations</option><option value="pending">En attente</option><option value="confirmed">Confirmées</option><option value="rejected">Refusées</option></select></label></div>
  {visible.length===0?<p className="muted empty">Aucune opération financière enregistrée.</p>:<div className="table-wrap"><table><thead><tr><th>Date</th><th>Livreur</th><th>Opération</th><th>Colis</th><th>Montant</th><th>Moyen</th><th>État</th><th>Action</th></tr></thead><tbody>{visible.map(row=>{
   const courier=couriers.find(c=>c.id===row.courier_id);
   const shipment=shipments.find(s=>s.id===row.shipment_id);
   return <tr key={row.id}><td>{new Date(row.recorded_at).toLocaleString("fr-FR")}</td><td>{courier?.full_name||"Livreur"}</td><td>{typeLabel[row.transaction_type]}</td><td>{shipment?.tracking_code||"—"}</td><td><strong>{Number(row.amount).toFixed(2)} MAD</strong></td><td>{row.payment_method==="cash"?"Espèces":row.payment_method==="bank_transfer"?"Virement":row.payment_method==="card"?"Carte":"Autre"}</td><td><span className={"cash-state "+row.status}>{statusLabel[row.status]}</span>{row.notes&&<small>{row.notes}</small>}</td><td>{row.status==="pending"?<div className="row-actions"><button onClick={()=>void review(row,"confirmed")}>Confirmer</button><button className="danger" onClick={()=>void review(row,"rejected")}>Refuser</button></div>:"—"}</td></tr>;
  })}</tbody></table></div>}
 </section>;
}
