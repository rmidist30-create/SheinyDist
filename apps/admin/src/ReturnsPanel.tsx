import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type ReturnRow = {
 id:string; shipment_id:string; customer_id:string; reason:string; description:string|null;
 status:string; admin_note:string|null; rejection_reason:string|null; requested_at:string;
 updated_at:string; reviewed_by:string|null; reviewed_at:string|null; refunded_at:string|null;
};
type ShipmentInfo = { id:string; tracking_code:string; recipient_name:string; city:string; customer_id:string };
type CustomerInfo = { id:string; full_name:string|null; phone:string|null };
const reasons:Record<string,string>={damaged:"Produit endommagé",wrong_item:"Mauvais produit",missing_item:"Article manquant",expired:"Produit expiré",not_as_described:"Non conforme à la description",customer_error:"Erreur de commande",changed_mind:"Changement d'avis",product_reaction:"Réaction / problème avec le produit",other:"Autre"};
const states:Record<string,string>={requested:"Demandé",accepted:"Accepté",pickup_scheduled:"Enlèvement programmé",picked_up:"Récupéré",received:"Reçu à l'entrepôt",inspected:"Inspecté",refunded:"Remboursé",rejected:"Refusé"};
const nextStates=["accepted","pickup_scheduled","picked_up","received","inspected","refunded","rejected"];
export default function ReturnsPanel(){
 const [rows,setRows]=useState<ReturnRow[]>([]);
 const [shipments,setShipments]=useState<Record<string,ShipmentInfo>>({});
 const [customers,setCustomers]=useState<Record<string,CustomerInfo>>({});
 const [filter,setFilter]=useState("active");
 const [loading,setLoading]=useState(true);
 const [busy,setBusy]=useState<string|null>(null);
 const [error,setError]=useState("");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data,error}=await supabase.from("shipment_returns").select("*").order("requested_at",{ascending:false});
  if(error){setError(error.message);setLoading(false);return;}
  const result=(data??[]) as ReturnRow[];setRows(result);
  const shipmentIds=[...new Set(result.map(x=>x.shipment_id))];
  const customerIds=[...new Set(result.map(x=>x.customer_id))];
  if(shipmentIds.length){
   const {data:items,error:e}=await supabase.from("shipments").select("id,tracking_code,recipient_name,city,customer_id").in("id",shipmentIds);
   if(e)setError(e.message);else setShipments(Object.fromEntries((items??[]).map((x:any)=>[x.id,x])));
  }else setShipments({});
  if(customerIds.length){
   const {data:items,error:e}=await supabase.from("profiles").select("id,full_name,phone").in("id",customerIds);
   if(e)setError(e.message);else setCustomers(Object.fromEntries((items??[]).map((x:any)=>[x.id,x])));
  }else setCustomers({});
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const update=async(row:ReturnRow,status:string)=>{
  if(busy)return;
  let rejection_reason=row.rejection_reason;
  let admin_note=row.admin_note;
  if(status==="rejected"){
   const reason=window.prompt("Motif obligatoire du refus :",rejection_reason??"");
   if(reason===null)return;
   if(!reason.trim()){setError("Le motif du refus est obligatoire.");return;}
   rejection_reason=reason.trim();
  }
  if(status==="inspected"||status==="refunded"){
   const note=window.prompt("Note de traitement (facultatif) :",admin_note??"");
   if(note===null)return;
   admin_note=note.trim()||null;
  }
  if(!window.confirm("Confirmer le passage à l'état « "+(states[status]??status)+" » ?"))return;
  setBusy(row.id);setError("");
  const now=new Date().toISOString();
  const patch:any={status,admin_note,rejection_reason,updated_at:now,reviewed_by:(await supabase.auth.getUser()).data.user?.id??null,reviewed_at:now};
  if(status==="refunded")patch.refunded_at=now;
  const {error}=await supabase.from("shipment_returns").update(patch).eq("id",row.id);
  if(error)setError(error.message);else await load();
  setBusy(null);
 };
 const visible=useMemo(()=>rows.filter(row=>filter==="all"||(filter==="active"&&!["refunded","rejected"].includes(row.status))||(filter==="closed"&&["refunded","rejected"].includes(row.status))),[rows,filter]);
 const counts={all:rows.length,active:rows.filter(x=>!["refunded","rejected"].includes(x.status)).length,closed:rows.filter(x=>["refunded","rejected"].includes(x.status)).length};
 return <section className="returns-panel list-panel">
  <div className="list-toolbar"><div><h2>Retours de colis</h2><p className="muted">Demandes clients et traitement des retours.</p></div><button className="secondary" onClick={()=>void load()}>Actualiser</button></div>
  <div className="return-stats"><span><b>{counts.all}</b> Total</span><span><b>{counts.active}</b> À traiter</span><span><b>{counts.closed}</b> Clôturés</span></div>
  <div className="expense-filters"><label>Afficher <select value={filter} onChange={e=>setFilter(e.target.value)}><option value="active">À traiter</option><option value="closed">Clôturés</option><option value="all">Tous</option></select></label></div>
  {error&&<p className="error notice">{error}</p>}
  {loading?<p className="muted">Chargement des retours…</p>:visible.length===0?<p className="muted empty">Aucune demande de retour.</p>:
   <div className="table-wrap"><table><thead><tr><th>Colis</th><th>Client</th><th>Motif</th><th>Date</th><th>État</th><th>Traitement</th></tr></thead><tbody>
   {visible.map(row=>{const shipment=shipments[row.shipment_id];const customer=customers[row.customer_id];return <tr key={row.id}>
    <td><strong>{shipment?.tracking_code??row.shipment_id.slice(0,8)}</strong><small>{shipment?.recipient_name??"—"} · {shipment?.city??""}</small></td>
    <td>{customer?.full_name??"Client"}<small>{customer?.phone??""}</small></td>
    <td>{reasons[row.reason]??row.reason}<small className="wrap-cell">{row.description??""}</small>{row.rejection_reason&&<small className="expense-reason">Refus : {row.rejection_reason}</small>}</td>
    <td>{new Date(row.requested_at).toLocaleDateString("fr-FR")}</td>
    <td><span className={"return-state "+row.status}>{states[row.status]??row.status}</span></td>
    <td>{!["refunded","rejected"].includes(row.status)?<select className="status-select" disabled={busy===row.id} value="" onChange={e=>{if(e.target.value)void update(row,e.target.value);}}>
      <option value="">Changer l'état…</option>{nextStates.filter(s=>s!==row.status).map(s=><option key={s} value={s}>{states[s]}</option>)}
    </select>:<span className="muted">Terminé</span>}</td>
   </tr>;})}
   </tbody></table></div>}
  <p className="finance-note">Le remboursement est marqué comme effectué manuellement après confirmation du remboursement réel. Cette action ne déclenche aucun paiement automatique.</p>
 </section>;
}