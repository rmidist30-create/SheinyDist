import { useCallback, useEffect, useState } from "react";
import { supabase } from "./lib/supabase";

type Expense = {
  id: string; courier_id: string; shipment_id: string | null; category: string;
  amount: number; currency: string; expense_date: string; description: string | null;
  receipt_path: string | null; status: "pending" | "approved" | "rejected";
  rejection_reason: string | null; created_at: string;
};
type Courier = { id: string; full_name: string | null; phone: string | null };
const categoryNames: Record<string,string> = {
  fuel:"Carburant", maintenance:"Entretien / réparation", toll:"Péage",
  parking:"Stationnement", phone:"Téléphone", other:"Autre"
};
const statusNames: Record<string,string> = { pending:"En attente", approved:"Approuvée", rejected:"Refusée" };

export default function ExpensesPanel() {
  const [items,setItems] = useState<Expense[]>([]);
  const [couriers,setCouriers] = useState<Courier[]>([]);
  const [loading,setLoading] = useState(false);
  const [error,setError] = useState("");
  const [filter,setFilter] = useState("pending");
  const [busy,setBusy] = useState<string|null>(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    const [expensesResult,couriersResult] = await Promise.all([
      supabase.from("expenses").select("*").order("expense_date",{ascending:false}).order("created_at",{ascending:false}),
      supabase.from("profiles").select("id,full_name,phone").eq("role","courier")
    ]);
    if (expensesResult.error) setError(expensesResult.error.message);
    else setItems((expensesResult.data ?? []) as Expense[]);
    if (couriersResult.error) setError(current => current || couriersResult.error.message);
    else setCouriers((couriersResult.data ?? []) as Courier[]);
    setLoading(false);
  },[]);

  useEffect(()=>{ void load(); },[load]);

  const review = async (expense: Expense, status: "approved"|"rejected") => {
    const reason = status === "rejected" ? window.prompt("Indiquez le motif du refus :")?.trim() : null;
    if (status === "rejected" && !reason) return;
    setBusy(expense.id); setError("");
    const { data:{user} } = await supabase.auth.getUser();
    const { error } = await supabase.from("expenses").update({
      status, reviewed_by:user?.id ?? null, reviewed_at:new Date().toISOString(),
      rejection_reason:reason
    }).eq("id",expense.id).eq("status","pending");
    if(error) setError(error.message);
    await load();
    setBusy(null);
  };

  const courierName = (id:string) => {
    const courier = couriers.find(c=>c.id===id);
    return courier?.full_name || courier?.phone || "Livreur";
  };
  const shown = filter === "all" ? items : items.filter(item=>item.status===filter);
  const totalPending = items.filter(item=>item.status==="pending").reduce((sum,item)=>sum+Number(item.amount),0);
  const totalApproved = items.filter(item=>item.status==="approved").reduce((sum,item)=>sum+Number(item.amount),0);

  return <section className="list-panel expenses-panel">
    <div className="list-toolbar">
      <div><h2>Gestion des dépenses</h2><p className="muted">Contrôle et validation des dépenses déclarées par les livreurs.</p></div>
      <button className="secondary" onClick={()=>void load()}>Actualiser</button>
    </div>
    <div className="expense-stats">
      <article><span>À valider</span><strong>{totalPending.toFixed(2)} MAD</strong></article>
      <article><span>Montant approuvé</span><strong>{totalApproved.toFixed(2)} MAD</strong></article>
      <article><span>Demandes en attente</span><strong>{items.filter(item=>item.status==="pending").length}</strong></article>
    </div>
    <div className="expense-filters">
      <label>Afficher
        <select value={filter} onChange={e=>setFilter(e.target.value)}>
          <option value="pending">En attente</option><option value="approved">Approuvées</option>
          <option value="rejected">Refusées</option><option value="all">Toutes</option>
        </select>
      </label>
    </div>
    {error && <p className="error notice">{error}</p>}
    {loading ? <p className="muted">Chargement des dépenses…</p> :
      shown.length===0 ? <p className="muted empty">Aucune dépense dans cette catégorie.</p> :
      <div className="table-wrap"><table><thead><tr><th>Date</th><th>Livreur</th><th>Catégorie</th><th>Montant</th><th>Détail</th><th>Statut</th><th>Décision</th></tr></thead>
        <tbody>{shown.map(item=><tr key={item.id}>
          <td>{new Date(item.expense_date+"T12:00:00").toLocaleDateString("fr-FR")}</td>
          <td>{courierName(item.courier_id)}</td>
          <td>{categoryNames[item.category]??item.category}</td>
          <td><strong>{Number(item.amount).toFixed(2)} MAD</strong></td>
          <td>{item.description || "—"}{item.rejection_reason && <small className="expense-reason">Motif : {item.rejection_reason}</small>}</td>
          <td><span className={"expense-status "+item.status}>{statusNames[item.status]}</span></td>
          <td>{item.status==="pending" ? <div className="row-actions">
            <button disabled={busy===item.id} onClick={()=>void review(item,"approved")}>Approuver</button>
            <button className="danger" disabled={busy===item.id} onClick={()=>void review(item,"rejected")}>Refuser</button>
          </div> : "—"}</td>
        </tr>)}</tbody></table></div>}
  </section>;
}
