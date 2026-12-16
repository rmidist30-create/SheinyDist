import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type NotificationRow = {
  id: string; title: string; body: string; notification_type: string;
  read_at: string | null; created_at: string;
};

export default function NotificationsPanel() {
  const [rows,setRows]=useState<NotificationRow[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const load=useCallback(async()=>{
    setBusy(true);setError("");
    const {data,error}=await supabase.from("notifications")
      .select("id,title,body,notification_type,read_at,created_at")
      .order("created_at",{ascending:false}).limit(40);
    if(error)setError(error.message);else setRows((data??[]) as NotificationRow[]);
    setBusy(false);
  },[]);
  useEffect(()=>{void load();},[load]);
  const markRead=async(id:string)=>{
    const {error}=await supabase.from("notifications").update({read_at:new Date().toISOString()}).eq("id",id);
    if(error)setError(error.message);else setRows(current=>current.map(row=>row.id===id?{...row,read_at:new Date().toISOString()}:row));
  };
  const unread=rows.filter(row=>!row.read_at).length;
  return <section className="notifications-panel">
    <div className="section-heading"><div><h2>Notifications</h2><p className="muted">Alertes automatiques des opérations.</p></div><button className="secondary" onClick={()=>void load()} disabled={busy}>{busy?"Actualisation…":"Actualiser"}</button></div>
    <div className="notification-count">{unread} non lue(s)</div>
    {error&&<p className="error">{error}</p>}
    {rows.length===0?<p className="muted empty">Aucune notification pour le moment.</p>:<div className="notification-list">
      {rows.map(row=><article className={row.read_at?"notification-item":"notification-item unread"} key={row.id}>
        <div><strong>{row.title}</strong><p>{row.body}</p><small>{new Date(row.created_at).toLocaleString("fr-FR")}</small></div>
        {!row.read_at&&<button className="secondary" onClick={()=>void markRead(row.id)}>Marquer lue</button>}
      </article>)}
    </div>}
  </section>;
}
