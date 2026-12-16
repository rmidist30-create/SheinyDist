import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type Courier={id:string;full_name:string|null;phone:string|null};
type Parcel={id:string;tracking_code:string;assigned_courier_id:string|null;recipient_name:string;recipient_phone:string;delivery_address:string;city:string;status:string};
type Pickup={id:string;requested_address:string;city:string;contact_name:string;contact_phone:string;status:string;notes:string|null};
type Candidate={id:string;kind:"delivery"|"pickup";reference:string;contactName:string;phone:string;address:string;city:string};
type RouteRow={id:string;name:string;courier_id:string;route_date:string;status:string;distance_meters:number|null;duration_seconds:number|null};
type StopRow={id:string;route_id:string;shipment_id:string|null;pickup_request_id:string|null;position:number;stop_type:string;address:string;contact_name:string|null;status:string};
type Geo={lat:number;lon:number};
const eligible=["picked_up","at_depot","out_for_delivery"];

async function geocode(address:string):Promise<Geo>{
 const response=await fetch("https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=ma&q="+encodeURIComponent(address+", Maroc"),{headers:{"Accept-Language":"fr"}});
 if(!response.ok)throw new Error("Le service de géolocalisation ne répond pas.");
 const results=await response.json();
 if(!results?.length)throw new Error("Adresse introuvable : "+address+". Précisez le quartier, la rue et la ville.");
 return {lat:Number(results[0].lat),lon:Number(results[0].lon)};
}
const wait=(ms:number)=>new Promise(resolve=>setTimeout(resolve,ms));
const km=(meters:number|null)=>meters==null?"—":(meters/1000).toFixed(1)+" km";
const mins=(seconds:number|null)=>seconds==null?"—":Math.round(seconds/60)+" min";

export default function RoutesPanel({adminId}:{adminId:string}){
 const [couriers,setCouriers]=useState<Courier[]>([]);
 const [parcels,setParcels]=useState<Parcel[]>([]);
 const [pickups,setPickups]=useState<Pickup[]>([]);
 const [routes,setRoutes]=useState<RouteRow[]>([]);
 const [stops,setStops]=useState<StopRow[]>([]);
 const [courierId,setCourierId]=useState("");
 const [selected,setSelected]=useState<string[]>([]);
 const [selectedPickups,setSelectedPickups]=useState<string[]>([]);
 const [startAddress,setStartAddress]=useState("Casablanca, Maroc");
 const [routeName,setRouteName]=useState("Tournée du jour");
 const [loading,setLoading]=useState(false);
 const [planning,setPlanning]=useState(false);
 const [error,setError]=useState("");
 const [preview,setPreview]=useState<{ordered:Candidate[];distance:number;duration:number;url:string}|null>(null);
 const load=useCallback(async()=>{
  setLoading(true);setError("");
  const [c,p,pr,r]=await Promise.all([
   supabase.from("profiles").select("id,full_name,phone").eq("role","courier").eq("is_active",true).order("full_name"),
   supabase.from("shipments").select("id,tracking_code,assigned_courier_id,recipient_name,recipient_phone,delivery_address,city,status").in("status",eligible).order("created_at",{ascending:true}),
   supabase.from("pickup_requests").select("id,requested_address,city,contact_name,contact_phone,status,notes").in("status",["pending","accepted"]).order("created_at",{ascending:true}),
   supabase.from("delivery_routes").select("id,name,courier_id,route_date,status,distance_meters,duration_seconds").in("status",["planned","in_progress"]).order("created_at",{ascending:false})
  ]);
  if(c.error)setError(c.error.message);else setCouriers((c.data??[]) as Courier[]);
  if(p.error)setError(current=>current||p.error.message);else setParcels((p.data??[]) as Parcel[]);
  if(pr.error)setError(current=>current||pr.error.message);else setPickups((pr.data??[]) as Pickup[]);
  if(r.error)setError(current=>current||r.error.message);else{
   const routeRows=(r.data??[]) as RouteRow[];setRoutes(routeRows);
   if(routeRows.length){
    const s=await supabase.from("delivery_route_stops").select("id,route_id,shipment_id,pickup_request_id,position,stop_type,address,contact_name,status").in("route_id",routeRows.map(x=>x.id)).order("position");
    if(s.error)setError(current=>current||s.error.message);else setStops((s.data??[]) as StopRow[]);
   }else setStops([]);
  }
  setLoading(false);
 },[]);
 useEffect(()=>{void load();},[load]);
 const activeParcelIds=new Set(stops.filter(s=>s.shipment_id&&s.status==="pending").map(s=>s.shipment_id as string));
 const activePickupIds=new Set(stops.filter(s=>s.pickup_request_id&&s.status==="pending").map(s=>s.pickup_request_id as string));
 const available=parcels.filter(p=>p.assigned_courier_id===courierId&&!activeParcelIds.has(p.id));
 const availablePickups=pickups.filter(p=>!activePickupIds.has(p.id));
 const toggle=(id:string)=>{setSelected(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);setPreview(null);};
 const togglePickup=(id:string)=>{setSelectedPickups(old=>old.includes(id)?old.filter(x=>x!==id):[...old,id]);setPreview(null);};
 const optimize=async()=>{
  setError("");setPreview(null);
  if(!courierId){setError("Choisissez un livreur.");return;}
  const deliveries:Candidate[]=available.filter(p=>selected.includes(p.id)).map(p=>({id:p.id,kind:"delivery",reference:p.tracking_code,contactName:p.recipient_name,phone:p.recipient_phone,address:p.delivery_address,city:p.city}));
  const collectionStops:Candidate[]=availablePickups.filter(p=>selectedPickups.includes(p.id)).map(p=>({id:p.id,kind:"pickup",reference:"Collecte",contactName:p.contact_name,phone:p.contact_phone,address:p.requested_address,city:p.city}));
  const chosen=[...deliveries,...collectionStops];
  if(chosen.length<2){setError("Sélectionnez au moins deux arrêts (livraisons et/ou collectes).");return;}
  if(!startAddress.trim()){setError("Saisissez le point de départ de la tournée.");return;}
  setPlanning(true);
  try{
   const coords:Geo[]=[];
   coords.push(await geocode(startAddress.trim()));
   for(let i=0;i<chosen.length;i++){
    await wait(1100);
    coords.push(await geocode(chosen[i].address+", "+chosen[i].city));
   }
   const coordString=coords.map(p=>p.lon+","+p.lat).join(";");
   const response=await fetch("https://router.project-osrm.org/trip/v1/driving/"+coordString+"?roundtrip=false&source=first&destination=last&overview=false&steps=false");
   if(!response.ok)throw new Error("Le moteur de calcul d'itinéraire est indisponible.");
   const result=await response.json();
   if(result.code!=="Ok"||!result.trips?.[0]||!result.waypoints)throw new Error("Impossible de calculer une tournée avec ces adresses.");
   const order=result.waypoints.map((w:any,index:number)=>({index,order:w.waypoint_index})).filter((x:any)=>x.index!==0).sort((a:any,b:any)=>a.order-b.order);
   const ordered:Candidate[]=order.map((x:any)=>chosen[x.index-1]).filter(Boolean);
   const trip=result.trips[0];
   const destinationParams=ordered.map(p=>p.address+", "+p.city);
   const mapsUrl="https://www.google.com/maps/dir/?api=1&origin="+encodeURIComponent(startAddress)+"&destination="+encodeURIComponent(destinationParams[destinationParams.length-1])+"&waypoints="+encodeURIComponent(destinationParams.slice(0,-1).join("|"))+"&travelmode=driving";
   setPreview({ordered,distance:Number(trip.distance),duration:Number(trip.duration),url:mapsUrl});
  }catch(e:any){setError(e?.message??"Erreur pendant l'optimisation.");}
  finally{setPlanning(false);}
 };
 const saveRoute=async()=>{
  if(!preview||!courierId)return;
  setPlanning(true);setError("");
  try{
   const {data:route,error:routeError}=await supabase.from("delivery_routes").insert({
    courier_id:courierId,name:routeName.trim()||"Tournée du jour",route_date:(()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-");})(),
    status:"planned",start_address:startAddress.trim(),distance_meters:Math.round(preview.distance),
    duration_seconds:Math.round(preview.duration),created_by:adminId
   }).select("id").single();
   if(routeError)throw routeError;
   const rows=preview.ordered.map((p,index)=>({
    route_id:route.id,shipment_id:p.kind==="delivery"?p.id:null,pickup_request_id:p.kind==="pickup"?p.id:null,
    stop_type:p.kind,position:index+1,address:p.address+", "+p.city,contact_name:p.contactName,contact_phone:p.phone,status:"pending"
   }));
   const {error:stopError}=await supabase.from("delivery_route_stops").insert(rows);
   if(stopError){await supabase.from("delivery_routes").delete().eq("id",route.id);throw stopError;}
   for(const pickupId of selectedPickups){
    const pickup=pickups.find(p=>p.id===pickupId);
    if(pickup?.status==="pending"){
     const {error:pickupError}=await supabase.from("pickup_requests").update({status:"accepted",updated_at:new Date().toISOString()}).eq("id",pickupId);
     if(pickupError){await supabase.from("delivery_routes").delete().eq("id",route.id);throw pickupError;}
    }
   }
   setPreview(null);setSelected([]);setSelectedPickups([]);await load();
  }catch(e:any){setError(e?.message??"Impossible d'enregistrer la tournée.");}
  finally{setPlanning(false);}
 };
 const openMaps=(url:string)=>window.open(url,"_blank","noopener,noreferrer");
 return <section className="list-panel routes-panel">
  <div className="list-toolbar"><div><h2>Optimisation des tournées</h2><p className="muted">Combinez les collectes et les livraisons, puis calculez l'ordre de passage pour un même livreur.</p></div><button className="secondary" onClick={()=>void load()} disabled={loading}>{loading?"Actualisation…":"Actualiser"}</button></div>
  <div className="route-form">
   <label>Livreur<select value={courierId} onChange={e=>{setCourierId(e.target.value);setSelected([]);setSelectedPickups([]);setPreview(null);}}><option value="">Choisir un livreur</option>{couriers.map(c=><option key={c.id} value={c.id}>{c.full_name||"Livreur sans nom"} {c.phone?"— "+c.phone:""}</option>)}</select></label>
   <label>Nom de la tournée<input value={routeName} onChange={e=>setRouteName(e.target.value)}/></label>
   <label className="route-start">Point de départ<input value={startAddress} onChange={e=>{setStartAddress(e.target.value);setPreview(null);}} placeholder="Dépôt, quartier, ville"/></label>
  </div>
  {courierId&&<div className="route-parcels">
   <h3>Livraisons disponibles ({available.length})</h3>
   {available.length===0?<p className="muted">Aucun colis prêt pour ce livreur. Attribuez-lui des colis et passez-les au statut « Enlevé », « Au dépôt » ou « En livraison ».</p>:
    <div className="route-checks">{available.map(p=><label className="route-check" key={p.id}><input type="checkbox" checked={selected.includes(p.id)} onChange={()=>toggle(p.id)}/><span><b>{p.tracking_code}</b> — {p.recipient_name}<small>{p.delivery_address}, {p.city}</small></span></label>)}</div>}
   <h3>Collectes disponibles ({availablePickups.length})</h3>
   {availablePickups.length===0?<p className="muted">Aucune demande de collecte en attente ou acceptée.</p>:
    <div className="route-checks">{availablePickups.map(p=><label className="route-check" key={p.id}><input type="checkbox" checked={selectedPickups.includes(p.id)} onChange={()=>togglePickup(p.id)}/><span><b>Collecte</b> — {p.contact_name}<small>{p.requested_address}, {p.city} • {p.contact_phone}</small></span></label>)}</div>}
   <button onClick={()=>void optimize()} disabled={planning||selected.length+selectedPickups.length<2}>{planning?"Calcul en cours…":"Optimiser l'ordre des arrêts ("+(selected.length+selectedPickups.length)+")"}</button>
  </div>}
  {error&&<p className="error notice">{error}</p>}
  {preview&&<div className="route-preview"><div className="route-metrics"><span><b>{km(preview.distance)}</b> Distance estimée</span><span><b>{mins(preview.duration)}</b> Conduite estimée</span><span><b>{preview.ordered.length}</b> Arrêts</span></div>
   <h3>Ordre de passage proposé</h3><ol>{preview.ordered.map((p,i)=><li key={p.kind+p.id}><b>{p.kind==="pickup"?"COLLECTE":p.reference}</b> — {p.contactName}<small>{p.address}, {p.city}</small></li>)}</ol>
   <div className="row-actions"><button onClick={()=>void saveRoute()} disabled={planning}>Enregistrer la tournée</button><button className="secondary" onClick={()=>openMaps(preview.url)}>Ouvrir dans Google Maps</button></div>
  </div>}
  <div className="route-existing"><h3>Tournées planifiées ou en cours</h3>
   {routes.length===0?<p className="muted">Aucune tournée enregistrée pour le moment.</p>:routes.map(route=><article className="route-card" key={route.id}>
    <div><b>{route.name}</b><small>{couriers.find(c=>c.id===route.courier_id)?.full_name||"Livreur"} • {new Date(route.route_date+"T12:00:00").toLocaleDateString("fr-FR")}</small></div>
    <span>{km(route.distance_meters)} • {mins(route.duration_seconds)}</span><strong>{route.status==="planned"?"Planifiée":"En cours"}</strong>
    <ol>{stops.filter(s=>s.route_id===route.id).sort((a,b)=>a.position-b.position).map(stop=><li key={stop.id}>{stop.stop_type==="pickup"?"Collecte":"Livraison"} — {stop.contact_name||"Arrêt"} : {stop.address}</li>)}</ol>
   </article>)}
  </div>
  <p className="route-disclaimer">Calcul pilote via OpenStreetMap / OSRM. Les temps sont des estimations de conduite, sans trafic en temps réel. Vérifiez les adresses et l'ordre proposé avant le départ.</p>
 </section>;
}
