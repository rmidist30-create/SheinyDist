import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "./lib/supabase";

type Courier = { id:string; full_name:string|null; phone:string|null };
type Shipment = { id:string; tracking_code:string; sender_name:string; sender_phone:string; pickup_address:string; recipient_name:string; recipient_phone:string; delivery_address:string; city:string; status:string; assigned_courier_id:string|null };
type Pickup = { id:string; customer_id:string; requested_address:string; city:string; contact_name:string; contact_phone:string; requested_at:string|null; status:string; notes:string|null };
type Route = { id:string; courier_id:string; route_date:string; name:string; status:string; start_address:string|null };
type Stop = { id:string; route_id:string; shipment_id:string|null; pickup_request_id:string|null; stop_type:string; position:number; address:string; contact_name:string|null; contact_phone:string|null; status:string; notes:string|null };

const pickupStatusLabel:Record<string,string>={pending:"En attente",accepted:"Acceptée",collected:"Collectée",cancelled:"Annulée"};
const routeStatusLabel:Record<string,string>={planned:"Planifiée",in_progress:"En cours",completed:"Terminée",cancelled:"Annulée"};

export default function OperationsPanel(){
 const [couriers,setCouriers]=useState<Courier[]>([]);
 const [shipments,setShipments]=useState<Shipment[]>([]);
 const [pickups,setPickups]=useState<Pickup[]>([]);
 const [routes,setRoutes]=useState<Route[]>([]);
 const [stops,setStops]=useState<Stop[]>([]);
 const [selectedShipments,setSelectedShipments]=useState<string[]>([]);
 const [selectedPickups,setSelectedPickups]=useState<string[]>([]);
 const [courierId,setCourierId]=useState("");
 const [routeDate,setRouteDate]=useState(new Date().toISOString().slice(0,10));
 const [routeName,setRouteName]=useState("Tournée du jour");
 const [startAddress,setStartAddress]=useState("Casablanca, Maroc");
 const [busy,setBusy]=useState(false);
 const [message,setMessage]=useState("");
 const [error,setError]=useState("");

 const load=useCallback(async()=>{
  setError("");
  const [c,s,p,r,t]=await Promise.all([
   supabase.from("profiles").select("id,full_name,phone").eq("role","courier").eq("is_active",true).order("full_name"),
   supabase.from("shipments").select("id,tracking_code,sender_name,sender_phone,pickup_address,recipient_name,recipient_phone,delivery_address,city,status,assigned_courier_id").not("status","in",'("delivered","returned","cancelled")').order("created_at",{ascending:false}),
   supabase.from("pickup_requests").select("*").in("status",["pending","accepted"]).order("created_at",{ascending:false}),
   supabase.from("delivery_routes").select("*").order("route_date",{ascending:false}).order("created_at",{ascending:false}),
   supabase.from("delivery_route_stops").select("*").order("position")
  ]);
  if(c.error)setError(c.error.message);else setCouriers((c.data??[]) as Courier[]);
  if(s.error)setError(s.error.message);else setShipments((s.data??[]) as Shipment[]);
  if(p.error)setError(p.error.message);else setPickups((p.data??[]) as Pickup[]);
  if(r.error)setError(r.error.message);else setRoutes((r.data??[]) as Route[]);
  if(t.error)setError(t.error.message);else setStops((t.data??[]) as Stop[]);
 },[]);
 useEffect(()=>{void load();},[load]);

 const selectedCount=selectedShipments.length*2+selectedPickups.length;
 const activeRoutes=routes.filter(r=>r.status!=="completed"&&r.status!=="cancelled").length;
 const stopsByRoute=useMemo(()=>stops.reduce<Record<string,Stop[]>>((acc,stop)=>{(acc[stop.route_id]??=[]).push(stop);return acc;},{}),[stops]);

 const updatePickup=async(p:Pickup,status:string)=>{
  setBusy(true);setError("");setMessage("");
  const {error}=await supabase.from("pickup_requests").update({status,updated_at:new Date().toISOString()}).eq("id",p.id);
  if(error)setError("Modification de la collecte impossible : "+error.message);
  else {setMessage("Demande de collecte mise à jour.");await load();}
  setBusy(false);
 };

 const createRoute=async()=>{
  if(!courierId){setError("Choisissez un livreur pour cette tournée.");return;}
  if(selectedCount===0){setError("Sélectionnez au moins un colis ou une demande de collecte.");return;}
  setBusy(true);setError("");setMessage("");
  try{
   const {data:userData}=await supabase.auth.getUser();
   const courier=couriers.find(c=>c.id===courierId);
   const {data:route,error:routeError}=await supabase.from("delivery_routes").insert({
    courier_id:courierId,route_date:routeDate,name:routeName.trim()||"Tournée",
    start_address:startAddress.trim()||null,created_by:userData.user?.id??null
   }).select("*").single();
   if(routeError)throw routeError;
   const routeStops:any[]=[];
   let position=1;
   for(const id of selectedPickups){
    const p=pickups.find(item=>item.id===id);if(!p)continue;
    routeStops.push({route_id:route.id,pickup_request_id:p.id,stop_type:"pickup",position:position++,address:[p.requested_address,p.city].filter(Boolean).join(", "),contact_name:p.contact_name,contact_phone:p.contact_phone});
   }
   for(const id of selectedShipments){
    const s=shipments.find(item=>item.id===id);if(!s)continue;
    routeStops.push({route_id:route.id,shipment_id:s.id,stop_type:"pickup",position:position++,address:[s.pickup_address,s.city].filter(Boolean).join(", "),contact_name:s.sender_name,contact_phone:s.sender_phone});
   }
   for(const id of selectedShipments){
    const s=shipments.find(item=>item.id===id);if(!s)continue;
    routeStops.push({route_id:route.id,shipment_id:s.id,stop_type:"delivery",position:position++,address:[s.delivery_address,s.city].filter(Boolean).join(", "),contact_name:s.recipient_name,contact_phone:s.recipient_phone});
   }
   const {error:stopsError}=await supabase.from("delivery_route_stops").insert(routeStops);
   if(stopsError)throw stopsError;
   const assigned=await Promise.all(selectedShipments.map(id=>supabase.from("shipments").update({assigned_courier_id:courierId}).eq("id",id).select("id")));
   const failed=assigned.find(item=>item.error);
   if(failed?.error)throw failed.error;
   if(assigned.some(item=>!item.data?.length))throw new Error("Un colis n'a pas pu être affecté au livreur sélectionné.");
   const events=await Promise.all(selectedShipments.map(id=>{
    const shipment=shipments.find(item=>item.id===id);
    return supabase.from("shipment_events").insert({shipment_id:id,actor_id:userData.user?.id,status:shipment?.status??"created",note:"Colis affecté à la tournée "+route.name+"."});
   }));
   const eventFailed=events.find(item=>item.error);
   if(eventFailed?.error)throw eventFailed.error;
   const accepted=await Promise.all(selectedPickups.map(id=>supabase.from("pickup_requests").update({status:"accepted",updated_at:new Date().toISOString()}).eq("id",id)));
   const pickupFailed=accepted.find(item=>item.error);
   if(pickupFailed?.error)throw pickupFailed.error;
   setSelectedShipments([]);setSelectedPickups([]);setMessage("Tournée créée et attribuée à "+(courier?.full_name||"votre livreur")+".");
   await load();
  }catch(e:any){setError(e?.message??"Impossible de créer la tournée.");}
  finally{setBusy(false);}
 };

 const setStopStatus=async(stop:Stop,status:string)=>{
  setBusy(true);setError("");
  const {error}=await supabase.from("delivery_route_stops").update({status}).eq("id",stop.id);
  if(error)setError(error.message);
  else {
   if(stop.pickup_request_id&&status==="completed"){
    await supabase.from("pickup_requests").update({status:"collected",updated_at:new Date().toISOString()}).eq("id",stop.pickup_request_id);
   }
   if(stop.shipment_id&&stop.stop_type==="pickup"&&status==="completed"){
    await supabase.from("shipments").update({status:"picked_up"}).eq("id",stop.shipment_id);
   }
   await load();
  }
  setBusy(false);
 };


 const moveStop=async(routeId:string,stopId:string,direction:-1|1)=>{
  const ordered=[...(stopsByRoute[routeId]??[])].sort((a,b)=>a.position-b.position);
  const index=ordered.findIndex(stop=>stop.id===stopId), next=index+direction;
  if(index<0||next<0||next>=ordered.length)return;
  setBusy(true);setError("");setMessage("");
  const swapped=[...ordered];
  [swapped[index],swapped[next]]=[swapped[next],swapped[index]];
  try{
   for(const stop of ordered){
    const {error}=await supabase.from("delivery_route_stops").update({position:stop.position+10000}).eq("id",stop.id);
    if(error)throw error;
   }
   for(let i=0;i<swapped.length;i++){
    const {error}=await supabase.from("delivery_route_stops").update({position:i+1}).eq("id",swapped[i].id);
    if(error)throw error;
   }
   setMessage("Ordre des arrêts mis à jour.");await load();
  }catch(e:any){
   setError("Réorganisation impossible : "+(e?.message??"erreur inconnue")+". Actualisez la tournée avant de continuer.");
   await load();
  }finally{setBusy(false);}
 };

 const setRouteStatus=async(route:Route,status:string)=>{
  setBusy(true);const {error}=await supabase.from("delivery_routes").update({status,updated_at:new Date().toISOString()}).eq("id",route.id);
  if(error)setError(error.message);else await load();setBusy(false);
 };
 const openMaps=(route:Route)=>{
  const routeStops=stopsByRoute[route.id]??[];
  if(routeStops.length===0)return;
  const ordered=[...routeStops].sort((a,b)=>a.position-b.position);
  const origin=route.start_address||ordered[0].address;
  const destination=ordered[ordered.length-1].address;
  const middle=ordered.slice(route.start_address?0:1,-1).map(s=>s.address);
  const url="https://www.google.com/maps/dir/?api=1&origin="+encodeURIComponent(origin)+"&destination="+encodeURIComponent(destination)+(middle.length?"&waypoints="+encodeURIComponent(middle.join("|")):"")+"&travelmode=driving";
  window.open(url,"_blank","noopener,noreferrer");
 };

 return <section className="operations-panel">
  <div className="list-toolbar"><div><h2>Collectes et tournées</h2><p className="muted">Demandes d'enlèvement, préparation et suivi des itinéraires.</p></div><button className="secondary" onClick={()=>void load()} disabled={busy}>Actualiser</button></div>
  <div className="operation-stats"><article><span>Collectes à traiter</span><strong>{pickups.length}</strong></article><article><span>Colis disponibles</span><strong>{shipments.length}</strong></article><article><span>Tournées actives</span><strong>{activeRoutes}</strong></article></div>
  {error&&<p className="error notice">{error}</p>}{message&&<p className="success notice">{message}</p>}
  <section className="operation-block">
   <h3>Créer une tournée</h3>
   <div className="route-form">
    <label>Nom de la tournée<input value={routeName} onChange={e=>setRouteName(e.target.value)} /></label>
    <label>Date<input type="date" value={routeDate} onChange={e=>setRouteDate(e.target.value)} /></label>
    <label>Livreur<select value={courierId} onChange={e=>setCourierId(e.target.value)}><option value="">Choisir un livreur</option>{couriers.map(c=><option key={c.id} value={c.id}>{c.full_name||"Livreur"} {c.phone?"— "+c.phone:""}</option>)}</select></label>
    <label className="route-start">Départ de la tournée<input value={startAddress} onChange={e=>setStartAddress(e.target.value)} placeholder="Dépôt, adresse de départ"/></label>
   </div>
   <div className="route-selection">
    <div><h4>Demandes de collecte</h4>{pickups.length===0?<p className="muted">Aucune demande.</p>:pickups.map(p=><label className="route-choice" key={p.id}><input type="checkbox" checked={selectedPickups.includes(p.id)} onChange={e=>setSelectedPickups(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/><span><strong>{p.contact_name}</strong><small>{p.requested_address}, {p.city}</small></span></label>)}</div>
    <div><h4>Colis à enlever et livrer</h4>{shipments.length===0?<p className="muted">Aucun colis disponible.</p>:shipments.map(s=><label className="route-choice" key={s.id}><input type="checkbox" checked={selectedShipments.includes(s.id)} onChange={e=>setSelectedShipments(old=>e.target.checked?[...old,s.id]:old.filter(id=>id!==s.id))}/><span><strong>{s.tracking_code} · {s.recipient_name}</strong><small>Collecte : {s.pickup_address} · Livraison : {s.delivery_address}, {s.city}</small></span></label>)}</div>
   </div>
   <p className="muted route-hint">Ordre initial : collectes, enlèvements des colis, puis livraisons. Vous pourrez ouvrir l'itinéraire dans Google Maps. L'optimisation automatique des distances et des horaires sera ajoutée dans une étape suivante.</p>
   <button onClick={()=>void createRoute()} disabled={busy||selectedCount===0||!courierId}>{busy?"Enregistrement…":"Créer la tournée ("+selectedCount+" arrêts)"}</button>
  </section>
  <section className="operation-block">
   <h3>Tournées préparées</h3>
   {routes.length===0?<p className="muted empty">Aucune tournée créée.</p>:routes.map(route=>{
    const routeStops=[...(stopsByRoute[route.id]??[])].sort((a,b)=>a.position-b.position);
    const courier=couriers.find(c=>c.id===route.courier_id);
    return <article className="route-card" key={route.id}>
     <div className="route-card-head"><div><h4>{route.name}</h4><p className="muted">{new Date(route.route_date+"T12:00:00").toLocaleDateString("fr-FR")} · {courier?.full_name||"Livreur assigné"}</p></div><span className={"route-state "+route.status}>{routeStatusLabel[route.status]??route.status}</span></div>
     <ol className="route-stops">{routeStops.map(stop=><li key={stop.id}><div className="stop-description"><strong>{stop.position}. {stop.stop_type==="pickup"?"Collecte / enlèvement":"Livraison"} — {stop.contact_name||"Contact"}</strong><small>{stop.address} {stop.contact_phone?"· "+stop.contact_phone:""}</small></div><div className="stop-controls"><div className="stop-order"><button type="button" className="secondary" title="Monter cet arrêt" disabled={busy||routeStops[0]?.id===stop.id} onClick={()=>void moveStop(route.id,stop.id,-1)}>↑</button><button type="button" className="secondary" title="Descendre cet arrêt" disabled={busy||routeStops[routeStops.length-1]?.id===stop.id} onClick={()=>void moveStop(route.id,stop.id,1)}>↓</button></div><select value={stop.status} disabled={busy} onChange={e=>void setStopStatus(stop,e.target.value)}><option value="pending">À faire</option><option value="completed">Terminé</option><option value="skipped">Ignoré</option></select></div></li>)}</ol>
     <div className="row-actions route-actions"><button onClick={()=>openMaps(route)} disabled={!routeStops.length}>Ouvrir l'itinéraire</button><button className="secondary" disabled={busy} onClick={()=>void setRouteStatus(route,"in_progress")}>Démarrer</button><button className="secondary" disabled={busy} onClick={()=>void setRouteStatus(route,"completed")}>Terminer</button></div>
    </article>;
   })}
  </section>
 </section>;
}
