import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type Pickup = {
 id:string; customer_id:string; requested_address:string; city:string;
 contact_name:string; contact_phone:string; requested_at:string|null;
 status:"pending"|"accepted"|"collected"|"cancelled"; notes:string|null; created_at:string;
};
const labels:Record<string,string>={pending:"En attente",accepted:"Acceptée",collected:"Collectée",cancelled:"Annulée"};
const order=["pending","accepted","collected","cancelled"];

export default function PickupsPanel(){
 const [rows,setRows]=useState<Pickup[]>([]);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState("");
 const [filter,setFilter]=useState("all");
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const {data,error}=await supabase.from("pickup_requests").select("id,customer_id,requested_address,city,contact_name,contact_phone,requested_at,status,notes,created_at").order("created_at",{ascending:false});
  if(error)setError("Chargement des collectes impossible : "+error.message);
  else setRows((data??[]) as Pickup[]);
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const changeStatus=async(row:Pickup,status:Pickup["status"])=>{
  setError("");
  const {error}=await supabase.from("pickup_requests").update({status,updated_at:new Date().toISOString()}).eq("id",row.id);
  if(error){setError("Modification impossible : "+error.message);return;}
  await load();
 };
 const visible=rows.filter(row=>filter==="all"||row.status===filter);
 return <section className="list-panel pickups-panel">
  <div className="list-toolbar"><div><h2>Demandes de collecte</h2><p className="muted">Demandes envoyées par les clients, à accepter puis à confirmer comme collectées.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>{loading?"Actualisation…":"Actualiser"}</button></div>
  <div className="pickup-stats">
   <span><b>{rows.length}</b> Total</span><span><b>{rows.filter(x=>x.status==="pending").length}</b> En attente</span>
   <span><b>{rows.filter(x=>x.status==="accepted").length}</b> Acceptées</span><span><b>{rows.filter(x=>x.status==="collected").length}</b> Collectées</span>
  </div>
  <div className="pickup-filter"><label>Afficher<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="all">Toutes</option>{order.map(key=><option key={key} value={key}>{labels[key]}</option>)}</select></label></div>
  {error&&<p className="error notice">{error}</p>}
  {loading?<p className="muted">Chargement des demandes…</p>:visible.length===0?<p className="muted empty">Aucune demande de collecte dans cette catégorie.</p>:
   <div className="table-wrap"><table><thead><tr><th>Contact</th><th>Adresse de collecte</th><th>Ville</th><th>Date souhaitée</th><th>Remarque</th><th>Statut</th><th>Action</th></tr></thead><tbody>
    {visible.map(row=><tr key={row.id}>
     <td><strong>{row.contact_name}</strong><small>{row.contact_phone}</small></td>
     <td className="pickup-address">{row.requested_address}</td><td>{row.city}</td>
     <td>{row.requested_at?new Date(row.requested_at).toLocaleString("fr-FR"):"Non précisée"}</td>
     <td className="pickup-address">{row.notes||"—"}</td>
     <td><span className={"pickup-state "+row.status}>{labels[row.status]??row.status}</span></td>
     <td><select className="status-select" aria-label={"Statut collecte "+row.contact_name} value={row.status} onChange={e=>void changeStatus(row,e.target.value as Pickup["status"])}>{order.map(key=><option key={key} value={key}>{labels[key]}</option>)}</select></td>
    </tr>)}
   </tbody></table></div>}
 </section>;
}
