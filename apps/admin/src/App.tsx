import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { jsPDF } from "jspdf";
import { supabase } from "./lib/supabase";
import ExpensesPanel from "./ExpensesPanel";
import CouriersPanel from "./CouriersPanel";
import PickupsPanel from "./PickupsPanel";
import RoutesPanel from "./RoutesPanel";
import OperationsPanel from "./OperationsPanel";
import CashPanel from "./CashPanel";
import FinancePanel from "./FinancePanel";
import ReturnsPanel from "./ReturnsPanel";
import NotificationsPanel from "./NotificationsPanel";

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
 const [shipments,setShipments]=useState<Shipment[]>([]); const [customers,setCustomers]=useState<Customer[]>([]); const [couriers,setCouriers]=useState<Customer[]>([]);
 const [showForm,setShowForm]=useState(false); const [search,setSearch]=useState("");
 const [form,setForm]=useState({customer_id:"",sender_name:"",sender_phone:"",pickup_address:"",recipient_name:"",recipient_phone:"",delivery_address:"",city:"Casablanca",description:"",cod_amount:"0",delivery_fee:"0"});
 useEffect(()=>{supabase.auth.getSession().then(({data})=>setUser(data.session?.user??null));const {data}=supabase.auth.onAuthStateChange((_e,s)=>setUser(s?.user??null));return()=>data.subscription.unsubscribe();},[]);
 useEffect(()=>{if(!user){setRole("");return;}supabase.from("profiles").select("role").eq("id",user.id).single().then(({data,error})=>{if(error)setError(error.message);else setRole(data?.role??"");});},[user]);
 const loadData=useCallback(async()=>{
  setLoading(true);setError("");
  const [s,c,drivers]=await Promise.all([
   supabase.from("shipments").select("*").order("created_at",{ascending:false}),
   supabase.from("profiles").select("id,full_name,phone").eq("role","customer").eq("is_active",true).order("full_name"),
   supabase.from("profiles").select("id,full_name,phone").eq("role","courier").eq("is_active",true).order("full_name")
  ]);
  if(s.error)setError(s.error.message);else setShipments((s.data??[]) as Shipment[]);
  if(c.error)setError(c.error.message);else setCustomers((c.data??[]) as Customer[]);
  if(drivers.error)setError(current=>current||drivers.error.message);else setCouriers((drivers.data??[]) as Customer[]);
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
 const assignCourier=async(s:Shipment,courierId:string)=>{
  setError("");
  const {error}=await supabase.from("shipments").update({assigned_courier_id:courierId||null}).eq("id",s.id);
  if(error){setError("Affectation impossible : "+error.message);return;}
  const courier=couriers.find(item=>item.id===courierId);
  const event=await supabase.from("shipment_events").insert({
   shipment_id:s.id,actor_id:user.id,status:s.status,
   note:courierId?"Colis affecté au livreur : "+(courier?.full_name||"Livreur"):"Affectation du livreur retirée"
  });
  if(event.error)setError("Affectation enregistrée, mais l'historique n'a pas été ajouté : "+event.error.message);
  await loadData();
 };
 const deleteShipment=async(s:Shipment)=>{
  if(!window.confirm("Supprimer le colis "+s.tracking_code+" ? Cette action est définitive."))return;
  const {error}=await supabase.from("shipments").delete().eq("id",s.id);
  if(error)setError(error.message);else await loadData();
 };
 const downloadDeliveryNotePdf=(s:Shipment)=>{
  try {
   const doc = new jsPDF({orientation:"portrait",unit:"mm",format:[58,220]});
   const left=3, right=55, width=52;
   let y=7;
   const center=(value:string,size:number,bold=false)=>{doc.setFont("helvetica",bold?"bold":"normal");doc.setFontSize(size);doc.text(value,29,y,{align:"center"});y+=size*0.42+1.2;};
   const line=()=>{doc.setDrawColor(130);doc.setLineDashPattern([1,1],0);doc.line(left,y,right,y);doc.setLineDashPattern([],0);y+=3;};
   const section=(label:string)=>{y+=2;doc.setFont("helvetica","bold");doc.setFontSize(8);doc.text(label,left,y);y+=3;doc.setDrawColor(40);doc.line(left,y,right,y);y+=3;};
   const field=(label:string,value:unknown)=>{
    doc.setFont("helvetica","normal");doc.setFontSize(6.5);doc.text(label.toUpperCase(),left,y);y+=2.8;
    doc.setFont("helvetica","bold");doc.setFontSize(8);
    const lines=doc.splitTextToSize(String(value??"—").trim()||"—",width);
    doc.text(lines,left,y);y+=lines.length*3.4+2;
   };
   center("SheinyDist",15,true);
   center("SERVICE DE LIVRAISON",6,false);
   line();
   center("BON DE LIVRAISON",10,true);
   center(s.tracking_code,9,true);
   center(new Date(s.created_at).toLocaleDateString("fr-FR"),7,false);
   section("EXPEDITION");
   field("Statut",statusName(s.status));
   field("Expéditeur",s.sender_name);
   field("Téléphone expéditeur",s.sender_phone);
   field("Adresse de collecte",s.pickup_address);
   section("DESTINATAIRE");
   field("Nom",s.recipient_name);
   field("Téléphone",s.recipient_phone);
   field("Ville",s.city);
   field("Adresse de livraison",s.delivery_address);
   field("Description",s.description);
   section("PAIEMENT");
   doc.setFont("helvetica","normal");doc.setFontSize(7);
   doc.text("Montant à encaisser",left,y);
   doc.setFont("helvetica","bold");doc.setFontSize(9);
   doc.text(Number(s.cod_amount||0).toFixed(2)+" MAD",right,y,{align:"right"});y+=5;
   doc.setFont("helvetica","normal");doc.setFontSize(7);
   doc.text("Frais de livraison",left,y);
   doc.setFont("helvetica","bold");doc.setFontSize(9);
   doc.text(Number(s.delivery_fee||0).toFixed(2)+" MAD",right,y,{align:"right"});y+=7;
   line();
   y+=4;doc.setFont("helvetica","normal");doc.setFontSize(7);
   doc.text("Signature expéditeur :",left,y);y+=14;doc.line(left,y,right,y);
   y+=7;doc.text("Signature destinataire :",left,y);y+=14;doc.line(left,y,right,y);
   y+=6;doc.setFontSize(5.5);doc.text("Document généré par SheinyDist",29,y,{align:"center"});
   doc.save("Bon-"+s.tracking_code+".pdf");
  } catch(e) {
   setError("Impossible de générer le PDF. Réessayez ou vérifiez le navigateur.");
  }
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
  {loading?<p className="muted">Chargement…</p>:visible.length===0?<p className="muted empty">Aucun colis trouvé.</p>:<div className="table-wrap"><table><thead><tr><th>Suivi</th><th>Destinataire</th><th>Ville</th><th>Date</th><th>Statut</th><th>Livreur</th><th>Actions</th></tr></thead><tbody>{visible.map(s=><tr key={s.id}><td><strong>{s.tracking_code}</strong></td><td>{s.recipient_name}<small>{s.recipient_phone}</small></td><td>{s.city}</td><td>{new Date(s.created_at).toLocaleDateString("fr-FR")}</td><td><select className="status-select" value={s.status} onChange={e=>void changeStatus(s,e.target.value)}>{statuses.map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></td><td><select className="status-select" aria-label={"Livreur pour "+s.tracking_code} value={s.assigned_courier_id||""} onChange={e=>void assignCourier(s,e.target.value)}><option value="">Non attribué</option>{couriers.map(driver=><option key={driver.id} value={driver.id}>{driver.full_name||"Livreur sans nom"}</option>)}</select></td><td><div className="row-actions"><button className="print-button" onClick={()=>downloadDeliveryNotePdf(s)}>Télécharger le bon PDF</button><button className="danger" onClick={()=>void deleteShipment(s)}>Supprimer</button></div></td></tr>)}</tbody></table></div>}
  </section>
  <RoutesPanel adminId={user.id} />
  <PickupsPanel />
  <CouriersPanel />
  <ExpensesPanel />
  <CashPanel />
  <OperationsPanel />
  <FinancePanel />
  <NotificationsPanel />
  <ReturnsPanel />
 </main>;
}
