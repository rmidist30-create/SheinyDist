import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "./lib/supabase";

type Customer = { id: string; full_name: string | null; phone: string | null };
type Shipment = {
 id: string; tracking_code: string; customer_id: string; assigned_courier_id: string | null;
 sender_name: string; sender_phone: string; pickup_address: string; recipient_name: string;
 recipient_phone: string; delivery_address: string; city: string; description: string | null;
 cod_amount: number; delivery_fee: number; status: string; created_at: string;
};
const statuses = [
 ["created","Créé"],["pickup_scheduled","Collecte programmée"],["picked_up","Enlevé"],
 ["at_depot","Au dépôt"],["out_for_delivery","En livraison"],["delivered","Livré"],
 ["delivery_failed","Échec de livraison"],["returned","Retourné"],["cancelled","Annulé"]
];
const statusName = (value:string) => statuses.find(([key])=>key===value)?.[1] ?? value;
const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, char => ({ "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[char] ?? char));

export default function App() {
 const [email,setEmail]=useState(""); const [password,setPassword]=useState("");
 const [user,setUser]=useState<any>(null); const [role,setRole]=useState("");
 const [error,setError]=useState(""); const [loading,setLoading]=useState(false);
 const [shipments,setShipments]=useState<Shipment[]>([]); const [customers,setCustomers]=useState<Customer[]>([]);
 const [showForm,setShowForm]=useState(false); const [search,setSearch]=useState("");
 const [form,setForm]=useState({customer_id:"",sender_name:"",sender_phone:"",pickup_address:"",recipient_name:"",recipient_phone:"",delivery_address:"",city:"Casablanca",description:"",cod_amount:"0",delivery_fee:"0"});
 useEffect(()=>{supabase.auth.getSession().then(({data})=>setUser(data.session?.user??null));const {data}=supabase.auth.onAuthStateChange((_e,s)=>setUser(s?.user??null));return()=>data.subscription.unsubscribe();},[]);
 useEffect(()=>{if(!user){setRole("");return;}supabase.from("profiles").select("role").eq("id",user.id).single().then(({data,error})=>{if(error)setError(error.message);else setRole(data?.role??"");});},[user]);
 const loadData=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,c]=await Promise.all([
   supabase.from("shipments").select("*").order("created_at",{ascending:false}),
   supabase.from("profiles").select("id,full_name,phone").eq("role","customer").eq("is_active",true).order("full_name")
  ]);
  if(s.error)setError(s.error.message);else setShipments((s.data??[]) as Shipment[]);
  if(c.error)setError(c.error.message);else setCustomers((c.data??[]) as Customer[]);
  setLoading(false);
 },[]);
 useEffect(()=>{if(role==="admin")void loadData();},[role,loadData]);
 const login=async(e:FormEvent)=>{e.preventDefault();setError("");const {error}=await supabase.auth.signInWithPassword({email,password});if(error)setError(error.message);};
 const createShipment=async(e:FormEvent)=>{
  e.preventDefault();setError("");
  if(!form.customer_id){setError("Sélectionnez un client avant de créer le colis.");return;}
  setLoading(true);
  const payload={customer_id:form.customer_id,sender_name:form.sender_name,sender_phone:form.sender_phone,pickup_address:form.pickup_address,recipient_name:form.recipient_name,recipient_phone:form.recipient_phone,delivery_address:form.delivery_address,city:form.city,description:form.description||null,cod_amount:Number(form.cod_amount)||0,delivery_fee:Number(form.delivery_fee)||0,status:"created"};
  const {data,error}=await supabase.from("shipments").insert(payload).select("id,tracking_code").single();
  if(error){setError(error.message);setLoading(false);return;}
  await supabase.from("shipment_events").insert({shipment_id:data.id,actor_id:user.id,status:"created",note:"Colis créé par l'administration"});
  setShowForm(false);setForm({customer_id:"",sender_name:"",sender_phone:"",pickup_address:"",recipient_name:"",recipient_phone:"",delivery_address:"",city:"Casablanca",description:"",cod_amount:"0",delivery_fee:"0"});
  await loadData();
 };
 const changeStatus=async(s:Shipment,next:string)=>{
  setError("");
  const {error}=await supabase.from("shipments").update({status:next}).eq("id",s.id);
  if(error){setError(error.message);return;}
  const event=await supabase.from("shipment_events").insert({shipment_id:s.id,actor_id:user.id,status:next,note:"Statut modifié par l'administration"});
  if(event.error)setError("Statut modifié, mais l'historique n'a pas été enregistré : "+event.error.message);
  await loadData();
 };
 const deleteShipment=async(s:Shipment)=>{
  if(!window.confirm("Supprimer le colis "+s.tracking_code+" ? Cette action est définitive."))return;
  const {error}=await supabase.from("shipments").delete().eq("id",s.id);
  if(error)setError(error.message);else await loadData();
 };
 const printDeliveryNote=(s:Shipment)=>{
  const printWindow=window.open("","_blank","width=900,height=700");
  if(!printWindow){setError("Autorisez les fenêtres pop-up pour imprimer le bon de livraison.");return;}
  const field=(label:string,value:unknown)=>`<div class="field"><span>${label}</span><strong>${escapeHtml(value||"—")}</strong></div>`;
  printWindow.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Bon de livraison ${escapeHtml(s.tracking_code)}</title><style>
  *{box-sizing:border-box}html,body{width:54mm;margin:0;padding:0;font-family:Arial,sans-serif;color:#111;font-size:9px}.sheet{width:54mm;margin:0 auto;padding:2mm}.top{display:block;text-align:center;border-bottom:1px dashed #333;padding-bottom:7px}.brand{font-size:17px;font-weight:800;letter-spacing:.4px}.subtitle{font-size:9px;margin-top:2px}.tracking{text-align:center;font-size:12px;font-weight:bold;margin-top:7px;overflow-wrap:anywhere}.title{text-align:center;font-size:13px;font-weight:bold;margin:10px 0 7px;text-transform:uppercase}.section{font-weight:bold;border-bottom:1px solid #333;padding:5px 0 3px;margin-top:7px}.grid{display:block}.field{padding:4px 0;border-bottom:1px dotted #bbb;overflow-wrap:anywhere}.field span{display:block;font-size:8px;text-transform:uppercase;color:#444;margin-bottom:2px}.field strong{display:block;font-size:10px;font-weight:600;line-height:1.25}.amounts{margin-top:8px;padding:7px 4px;border:1px solid #333;display:block}.amounts>div{display:flex;justify-content:space-between;gap:4px;padding:2px 0}.amounts small{font-size:8px}.amounts strong{font-size:10px}.signature{display:block;margin-top:15px}.sign{min-height:36px;border-top:1px solid #333;padding-top:4px;margin-top:12px;text-align:center;font-size:8px}.foot{margin-top:9px;padding-top:5px;border-top:1px dashed #777;text-align:center;font-size:7px;line-height:1.3}@page{size:58mm auto;margin:0}@media print{html,body{width:58mm;margin:0!important;padding:0!important}.sheet{width:54mm;margin:0;padding:2mm;break-inside:avoid;page-break-inside:avoid}}</style></head><body><main class="sheet">
  <div class="top"><div><div class="brand">SheinyDist</div><div class="subtitle">Service de livraison</div></div><div class="tracking">N° de suivi<br>${escapeHtml(s.tracking_code)}</div></div>
  <div class="title">Bon de livraison</div><div class="section">Informations de l'expédition</div><div class="grid">
  ${field("Date",new Date(s.created_at).toLocaleDateString("fr-FR"))}${field("Statut",statusName(s.status))}
  ${field("Expéditeur",s.sender_name)}${field("Téléphone expéditeur",s.sender_phone)}
  ${field("Adresse de collecte",s.pickup_address)}${field("Destinataire",s.recipient_name)}
  ${field("Téléphone destinataire",s.recipient_phone)}${field("Ville",s.city)}
  ${field("Adresse de livraison",s.delivery_address)}${field("Description du colis",s.description)}
  </div><div class="amounts"><div><small>Montant à encaisser</small><br><strong>${Number(s.cod_amount||0).toFixed(2)} MAD</strong></div><div><small>Frais de livraison</small><br><strong>${Number(s.delivery_fee||0).toFixed(2)} MAD</strong></div></div>
  <div class="signature"><div class="sign">Signature de l'expéditeur</div><div class="sign">Signature du destinataire</div></div><div class="foot">Document généré par SheinyDist • Conservez ce bon pour le suivi de l'expédition.</div></main></body></html>`);
  printWindow.document.close();printWindow.focus();printWindow.print();
 };
 if(!user)return <main className="login"><form className="panel" onSubmit={login}><h1>SheinyDist</h1><p>Administration</p><label>E-mail<input type="email" required value={email} onChange={e=>setEmail(e.target.value)}/></label><label>Mot de passe<input type="password" required value={password} onChange={e=>setPassword(e.target.value)}/></label><button>Se connecter</button>{error&&<p className="error">{error}</p>}</form></main>;
 if(role!=="admin")return <main className="login"><section className="panel"><h2>Accès réservé</h2><p>Ce compte ne possède pas le rôle administrateur.</p><button onClick={()=>supabase.auth.signOut()}>Se déconnecter</button></section></main>;
 const visible=shipments.filter(s=>[s.tracking_code,s.recipient_name,s.recipient_phone,s.city].join(" ").toLowerCase().includes(search.toLowerCase()));
 return <main className="dashboard">
  <header><div><h1>SheinyDist</h1><p>Tableau de bord administrateur</p></div><button className="secondary" onClick={()=>supabase.auth.signOut()}>Déconnexion</button></header>
  <div className="section-heading"><div><h2>Gestion des colis</h2><p className="muted">Créer, suivre et gérer les expéditions.</p></div><button onClick={()=>setShowForm(v=>!v)}>{showForm?"Fermer":"＋ Nouveau colis"}</button></div>
  <section className="stats"><article><span>Total des colis</span><strong>{shipments.length}</strong></article><article><span>En cours</span><strong>{shipments.filter(s=>!["delivered","cancelled","returned"].includes(s.status)).length}</strong></article><article><span>Livrés</span><strong>{shipments.filter(s=>s.status==="delivered").length}</strong></article></section>
  {error&&<p className="error notice">{error}</p>}
  {showForm&&<form className="shipment-form" onSubmit={createShipment}>
   <h3>Nouveau colis</h3>
   {customers.length===0?<p className="hint">Aucun client actif n'est enregistré. Créez d'abord un compte client dans Supabase Auth ; son profil apparaîtra ici automatiquement.</p>:<label>Client propriétaire<select required value={form.customer_id} onChange={e=>setForm({...form,customer_id:e.target.value})}><option value="">Choisir un client</option>{customers.map(c=><option key={c.id} value={c.id}>{c.full_name||"Client sans nom"} {c.phone?"— "+c.phone:""}</option>)}</select></label>}
   <div className="form-grid"><label>Expéditeur<input required value={form.sender_name} onChange={e=>setForm({...form,sender_name:e.target.value})}/></label><label>Téléphone expéditeur<input required value={form.sender_phone} onChange={e=>setForm({...form,sender_phone:e.target.value})}/></label><label>Adresse de collecte<input required value={form.pickup_address} onChange={e=>setForm({...form,pickup_address:e.target.value})}/></label><label>Destinataire<input required value={form.recipient_name} onChange={e=>setForm({...form,recipient_name:e.target.value})}/></label><label>Téléphone destinataire<input required value={form.recipient_phone} onChange={e=>setForm({...form,recipient_phone:e.target.value})}/></label><label>Ville<input required value={form.city} onChange={e=>setForm({...form,city:e.target.value})}/></label><label className="wide">Adresse de livraison<input required value={form.delivery_address} onChange={e=>setForm({...form,delivery_address:e.target.value})}/></label><label>Description du colis<input value={form.description} onChange={e=>setForm({...form,description:e.target.value})}/></label><label>Montant à encaisser (MAD)<input type="number" min="0" step="0.01" value={form.cod_amount} onChange={e=>setForm({...form,cod_amount:e.target.value})}/></label><label>Frais de livraison (MAD)<input type="number" min="0" step="0.01" value={form.delivery_fee} onChange={e=>setForm({...form,delivery_fee:e.target.value})}/></label></div>
   <button type="submit" disabled={loading||customers.length===0}>{loading?"Enregistrement…":"Créer le colis"}</button>
  </form>}
  <section className="list-panel"><div className="list-toolbar"><h3>Liste des colis</h3><input className="search" placeholder="Rechercher un colis…" value={search} onChange={e=>setSearch(e.target.value)}/><button className="secondary" onClick={()=>void loadData()}>Actualiser</button></div>
  {loading?<p className="muted">Chargement…</p>:visible.length===0?<p className="muted empty">Aucun colis trouvé.</p>:<div className="table-wrap"><table><thead><tr><th>Suivi</th><th>Destinataire</th><th>Ville</th><th>Date</th><th>Statut</th><th>Actions</th></tr></thead><tbody>{visible.map(s=><tr key={s.id}><td><strong>{s.tracking_code}</strong></td><td>{s.recipient_name}<small>{s.recipient_phone}</small></td><td>{s.city}</td><td>{new Date(s.created_at).toLocaleDateString("fr-FR")}</td><td><select className="status-select" value={s.status} onChange={e=>void changeStatus(s,e.target.value)}>{statuses.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></td><td><div className="row-actions"><button className="print-button" onClick={()=>printDeliveryNote(s)}>Imprimer le bon</button><button className="danger" onClick={()=>void deleteShipment(s)}>Supprimer</button></div></td></tr>)}</tbody></table></div>}
  </section>
 </main>;
}
