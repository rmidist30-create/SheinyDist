import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type Courier = { id:string; full_name:string|null; phone:string|null; is_active:boolean };

export default function CouriersPanel() {
  const [couriers,setCouriers]=useState<Courier[]>([]);
  const [loading,setLoading]=useState(false);
  const [busy,setBusy]=useState<string|null>(null);
  const [error,setError]=useState("");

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

  const toggle=async(courier:Courier)=>{
    const next=!courier.is_active;
    if(!window.confirm((next?"Réactiver":"Désactiver")+" le compte de "+(courier.full_name||"ce livreur")+" ?"))return;
    setBusy(courier.id);setError("");
    const {data,error}=await supabase.from("profiles").update({is_active:next})
      .eq("id",courier.id).eq("role","courier").select("id,is_active").maybeSingle();
    if(error)setError("Modification impossible : "+error.message);
    else if(!data)setError("Aucun changement enregistré. Vérifiez les droits administrateur.");
    else setCouriers(items=>items.map(item=>item.id===courier.id?{...item,is_active:data.is_active}:item));
    setBusy(null);
  };

  const active=couriers.filter(c=>c.is_active).length;
  return <section className="list-panel couriers-panel">
    <div className="list-toolbar"><div><h3>Gestion des livreurs</h3><p className="muted">Comptes livreurs déjà enregistrés dans SheinyDist.</p></div><button className="secondary" onClick={()=>void load()}>Actualiser</button></div>
    <div className="courier-counts"><span>{couriers.length} compte(s)</span><span>{active} actif(s)</span><span>{couriers.length-active} désactivé(s)</span></div>
    {error&&<p className="error notice">{error}</p>}
    {loading?<p className="muted">Chargement…</p>:couriers.length===0?<p className="muted empty">Aucun compte livreur. La création sécurisée des comptes sera ajoutée avec la fonction serveur d’administration.</p>:
      <div className="table-wrap"><table><thead><tr><th>Livreur</th><th>Téléphone</th><th>État</th><th>Action</th></tr></thead><tbody>
        {couriers.map(c=><tr key={c.id}><td><strong>{c.full_name||"Livreur sans nom"}</strong></td><td>{c.phone||"—"}</td><td><span className={"courier-state "+(c.is_active?"active":"inactive")}>{c.is_active?"Actif":"Désactivé"}</span></td><td><button className={c.is_active?"danger":"print-button"} disabled={busy===c.id} onClick={()=>void toggle(c)}>{busy===c.id?"Enregistrement…":c.is_active?"Désactiver":"Réactiver"}</button></td></tr>)}
      </tbody></table></div>}
  </section>;
}
