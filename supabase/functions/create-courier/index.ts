import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: Record<string, unknown>, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !anonKey || !serviceRoleKey) {
  throw new Error("Missing required Supabase Edge Function environment variables.");
}

const adminClient = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) {
    return json({ error: "Connexion administrateur requise." }, 401);
  }

  const accessToken = authorization.slice("Bearer ".length).trim();
  const callerClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const { data: userData, error: userError } = await callerClient.auth.getUser(accessToken);
  if (userError || !userData.user) return json({ error: "Session invalide ou expirée." }, 401);

  const { data: callerProfile, error: profileError } = await adminClient
    .from("profiles")
    .select("role,is_active")
    .eq("id", userData.user.id)
    .maybeSingle();

  if (profileError) {
    console.error("Admin profile lookup failed:", profileError.message);
    return json({ error: "Impossible de vérifier les droits administrateur." }, 500);
  }
  if (callerProfile?.role !== "admin" || callerProfile.is_active !== true) {
    return json({ error: "Seul un administrateur actif peut créer un compte livreur." }, 403);
  }

  let body: { full_name?: unknown; phone?: unknown; email?: unknown; password?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Données JSON invalides." }, 400);
  }

  const fullName = typeof body.full_name === "string" ? body.full_name.trim() : "";
  const phone = typeof body.phone === "string" ? body.phone.trim() : "";
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body.password === "string" ? body.password : "";

  if (fullName.length < 2 || fullName.length > 120) {
    return json({ error: "Le nom complet doit contenir entre 2 et 120 caractères." }, 400);
  }
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
    return json({ error: "Adresse e-mail invalide." }, 400);
  }
  if (password.length < 10 || password.length > 128) {
    return json({ error: "Le mot de passe provisoire doit contenir entre 10 et 128 caractères." }, 400);
  }
  if (phone.length > 40) return json({ error: "Numéro de téléphone trop long." }, 400);

  const { data: created, error: createError } = await adminClient.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName, phone: phone || null },
  });

  if (createError || !created.user) {
    const message = createError?.message ?? "La création du compte a échoué.";
    const status = /already|registered|exists/i.test(message) ? 409 : 400;
    return json({ error: status === 409 ? "Cette adresse e-mail possède déjà un compte." : message }, status);
  }

  const newUserId = created.user.id;
  const { error: updateError } = await adminClient
    .from("profiles")
    .update({ full_name: fullName, phone: phone || null, role: "courier", is_active: true })
    .eq("id", newUserId);

  if (updateError) {
    console.error("Courier profile update failed; rolling back auth user:", updateError.message);
    const { error: rollbackError } = await adminClient.auth.admin.deleteUser(newUserId);
    if (rollbackError) console.error("Courier auth rollback failed:", rollbackError.message);
    return json({ error: "Le profil livreur n'a pas pu être créé. Aucun compte partiel ne doit être utilisé." }, 500);
  }

  return json({
    success: true,
    courier: { id: newUserId, email, full_name: fullName, phone: phone || null },
  }, 201);
});
