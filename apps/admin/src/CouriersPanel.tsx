import { useCallback, useEffect, useState } from "react";
import type { FormEvent } from "react";
import { supabase } from "./lib/supabase";

type Courier = { id:string; full_name:string|null; phone:string|null; is_active:boolean };

export default function CouriersPanel() {
  const [couriers,setCouriers]=useState<Courier[]>([]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState<string|null>(null);
  const [creating,setCreating]=useState(false);
  const [error,setError]=useState("");
  const [success,setSuccess]=useState("");
  const [form,setForm]=useState({full_name:"",phone:"",email:"",password:""});

  const load=useCallback(async()=>{
    setLoading(true);setError("");
    const {data,error}=await supabase.from("profiles")
      .select("id,full_name,phone,is_active").eq("role","courier")
      .order("full_name",{ascending:true});
    if(error)setError(error.message);
    else setCouriers((data??[]) as Courier[]);
    setLoading(false);
  },[]);
  useEffect(()=>{void load();},[load]);

  const createCourier=async(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();setCreating(true);setError("");setSuccess("");
    const {data,error}=await supabase.functions.invoke("create-courier",{
      body:{...form,email:form.email.trim().toLowerCase(),full_name:form.full_name.trim(),phone:form.phone.trim()},
    });
    if(error)setError("Création impossible : "+error.message);
    else if(data?.error)setError(data.error);
    else{
      setSuccess("Compte livreur créé. Communiquez son e-mail et son mot de passe provisoire de manière privée.");
      setForm({full_name:"",phone:"",email:"",password:""});
      await load();
    }
    setCreating(false);
  };

  const toggle=async(courier:Courier)=>{
    const next=!courier.is_active;
    if(!window.confirm((next?"Réactiver":"Désactiver")+" le compte de "+(courier.full_name||"ce livreur")+" ?"))return;
    setBusy(courier.id);setError("");setSuccess("");
    const {data,error}=await supabase.from("profiles").update({is_active:next})
      .eq("id",courier.id).eq("role","courier").select("id,is_active").maybeSingle();
    if(error)setError("Modification impossible : "+error.message);
    else if(!data)setError("Aucun changement enregistré. Vérifiez les droits administrateur.");
    else setCouriers(items=>items.map(item=>item.id===courier.id?{...item,is_active:data.is_active}:item));
    setBusy(null);
  };

  const active=couriers.filter(c=>c.is_active).length;
  return <section className="list-panel couriers-panel">
    <div className="list-toolbar"><div><h3>Gestion des livreurs</h3><p className="muted">Créer et gérer les accès des livreurs.</p></div><button className="secondary" onClick={()=>void load()}>Actualiser</button></div>
    <form className="courier-create-form" onSubmit={createCourier}>
      <h4>Créer un compte livreur</h4>
      <div className="courier-form-grid">
        <label>Nom complet<input required value={form.full_name} onChange={e=>setForm(v=>({...v,full_name:e.target.value}))} placeholder="Nom du livreur"/></label>
        <label>Téléphone<input value={form.phone} onChange={e=>setForm(v=>({...v,phone:e.target.value}))} placeholder="06…"/></label>
        <label>E-mail de connexion<input required type="email" autoComplete="email" value={form.email} onChange={e=>setForm(v=>({...v,email:e.target.value}))} placeholder="livreur@exemple.com"/></label>
        <label>Mot de passe provisoire<input required type="password" minLength={10} autoComplete="new-password" value={form.password} onChange={e=>setForm(v=>({...v,password:e.target.value}))} placeholder="10 caractères minimum"/></label>
      </div>
      <p className="muted">Le mot de passe provisoire doit être communiqué au livreur en privé.</p>
      <button className="print-button" type="submit" disabled={creating}>{creating?"Création sécurisée…":"Créer le compte"}</button>
    </form>
    {success&&<p className="success notice">{success}</p>}
    <div className="courier-counts"><span>{couriers.length} compte(s)</span><span>{active} actif(s)</span><span>{couriers.length-active} désactivé(s)</span></div>
    {error&&<p className="error notice">{error}</p>}
    {loading?<p className="muted">Chargement…</p>:couriers.length===0?<p className="muted empty">Aucun compte livreur enregistré.</p>:
      <div className="table-wrap"><table><thead><tr><th>Livreur</th><th>Téléphone</th><th>État</th><th>Action</th></tr></thead><tbody>
        {couriers.map(c=><tr key={c.id}><td><strong>{c.full_name||"Livreur sans nom"}</strong></td><td>{c.phone||"—"}</td><td><span className={"courier-state "+(c.is_active?"active":"inactive")}>{c.is_active?"Actif":"Désactivé"}</span></td><td><button className={c.is_active?"danger":"print-button"} disabled={busy===c.id} onClick={()=>void toggle(c)}>{busy===c.id?"Enregistrement…":c.is_active?"Désactiver":"Réactiver"}</button></td></tr>)}
      </tbody></table></div>}
  </section>;
}
