import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Shipment = {
 id:string; tracking_code:string; recipient_name:string; recipient_phone:string;
 assigned_courier_id:string|null; cod_amount:number; delivery_fee:number; status:string;
};
type Payment = { id:string; shipment_id:string; amount:number; status:string; payment_method:string|null; paid_at:string|null };
type Courier = { id:string; full_name:string|null };

export default function FinancePanel(){
 const [shipments,setShipments]=useState<Shipment[]>([]);
 const [payments,setPayments]=useState<Payment[]>([]);
 const [couriers,setCouriers]=useState<Courier[]>([]);
 const [loading,setLoading]=useState(false);
 const [busyId,setBusyId]=useState("");
 const [error,setError]=useState("");
 const [message,setMessage]=useState("");
 const [filter,setFilter]=useState("to_collect");

 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,p,c]=await Promise.all([
   supabase.from("shipments").select("id,tracking_code,recipient_name,recipient_phone,assigned_courier_id,cod_amount,delivery_fee,status").gt("cod_amount",0).order("created_at",{ascending:false}),
   supabase.from("payments").select("id,shipment_id,amount,status,payment_method,paid_at").order("created_at",{ascending:false}),
   supabase.from("profiles").select("id,full_name").eq("role","courier")
  ]);
  if(s.error)setError(s.error.message);else setShipments((s.data??[]) as Shipment[]);
  if(p.error)setError(current=>current||p.error.message);else setPayments((p.data??[]) as Payment[]);
  if(c.error)setError(current=>current||c.error.message);else setCouriers((c.data??[]) as Courier[]);
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);

 const paymentByShipment=useMemo(()=>{
  const map=new Map<string,Payment>();
  for(const payment of payments){if(!map.has(payment.shipment_id))map.set(payment.shipment_id,payment);}
  return map;
 },[payments]);
 const rows=shipments.map(shipment=>({shipment,payment:paymentByShipment.get(shipment.id)??null}));
 const pending=rows.filter(row=>row.payment?.status!=="paid");
 const collected=rows.filter(row=>row.payment?.status==="paid");
 const totalPending=pending.reduce((sum,row)=>sum+Number(row.shipment.cod_amount||0),0);
 const totalCollected=collected.reduce((sum,row)=>sum+Number(row.payment?.amount||0),0);
 const totalFees=shipments.reduce((sum,row)=>sum+Number(row.delivery_fee||0),0);
 const visible=rows.filter(row=>filter==="all"||(filter==="to_collect"?row.payment?.status!=="paid":row.payment?.status==="paid"));

 const confirmCollection=async(shipment:Shipment)=>{
  setBusyId(shipment.id);setError("");setMessage("");
  const existing=paymentByShipment.get(shipment.id);
  const payload={amount:Number(shipment.cod_amount),currency:"MAD",status:"paid" as const,payment_method:"cash_on_delivery",paid_at:new Date().toISOString()};
  const result=existing
   ? await supabase.from("payments").update(payload).eq("id",existing.id)
   : await supabase.from("payments").insert({...payload,shipment_id:shipment.id});
  if(result.error)setError("Encaissement impossible : "+result.error.message);
  else {setMessage("Encaissement confirmé pour le colis "+shipment.tracking_code+".");await load();}
  setBusyId("");
 };

 return <section className="finance-panel list-panel">
  <div className="list-toolbar"><div><h2>Encaissements et finances</h2><p className="muted">Suivi des montants à encaisser à la livraison (MAD).</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>Actualiser</button></div>
  <div className="finance-stats">
   <article><span>À encaisser</span><strong>{totalPending.toFixed(2)} MAD</strong><small>{pending.length} colis</small></article>
   <article><span>Encaissé</span><strong>{totalCollected.toFixed(2)} MAD</strong><small>{collected.length} colis</small></article>
   <article><span>Frais de livraison prévus</span><strong>{totalFees.toFixed(2)} MAD</strong><small>{shipments.length} colis avec paiement à la livraison</small></article>
  </div>
  {error&&<p className="error notice">{error}</p>}{message&&<p className="success notice">{message}</p>}
  <div className="finance-filter"><label>Afficher<select value={filter} onChange={e=>setFilter(e.target.value)}><option value="to_collect">À encaisser</option><option value="collected">Encaissés</option><option value="all">Tous</option></select></label></div>
  {loading?<p className="muted">Chargement des encaissements…</p>:visible.length===0?<p className="muted empty">Aucun encaissement dans cette catégorie.</p>:
   <div className="table-wrap"><table><thead><tr><th>Colis</th><th>Destinataire</th><th>Livreur</th><th>Montant COD</th><th>Frais livraison</th><th>Encaissement</th><th>Action</th></tr></thead><tbody>
    {visible.map(({shipment,payment})=><tr key={shipment.id}>
     <td><strong>{shipment.tracking_code}</strong><small>{shipment.status}</small></td>
     <td>{shipment.recipient_name}<small>{shipment.recipient_phone}</small></td>
     <td>{couriers.find(c=>c.id===shipment.assigned_courier_id)?.full_name||"Non attribué"}</td>
     <td><strong>{Number(shipment.cod_amount).toFixed(2)} MAD</strong></td>
     <td>{Number(shipment.delivery_fee).toFixed(2)} MAD</td>
     <td><span className={"pickup-state "+(payment?.status==="paid"?"collected":"pending")}>{payment?.status==="paid"?"Encaissé":"À encaisser"}</span>{payment?.paid_at&&<small>{new Date(payment.paid_at).toLocaleString("fr-FR")}</small>}</td>
     <td>{payment?.status==="paid"?<span className="muted">Confirmé</span>:<button disabled={busyId===shipment.id} onClick={()=>void confirmCollection(shipment)}>{busyId===shipment.id?"Enregistrement…":"Confirmer l'encaissement"}</button>}</td>
    </tr>)}
   </tbody></table></div>}
  <p className="muted finance-note">Cette action enregistre un paiement en espèces à la livraison. Elle ne confirme pas encore la remise de l'argent du livreur à la caisse.</p>
 </section>;
}
