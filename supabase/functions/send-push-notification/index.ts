import { createClient } from "npm:@supabase/supabase-js@2";

type NotificationRecord = {
  id: string;
  recipient_id: string;
  title: string;
  body: string;
  notification_type: string;
  related_shipment_id: string | null;
  related_return_id: string | null;
};

type DatabaseWebhookPayload = {
  type: "INSERT";
  table: "notifications";
  schema: "public";
  record: NotificationRecord;
};

const supabaseUrl = Deno.env.get("SUPABASE_URL");
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

if (!supabaseUrl || !serviceRoleKey) {
  throw new Error("Missing Supabase server environment variables.");
}

const admin = createClient(supabaseUrl, serviceRoleKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return Response.json({ error: "Method not allowed" }, { status: 405 });
  }

  let payload: DatabaseWebhookPayload;
  try {
    payload = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON payload" }, { status: 400 });
  }

  if (payload.table !== "notifications" || payload.type !== "INSERT" ||
      payload.schema !== "public" || !payload.record?.recipient_id) {
    return Response.json({ ignored: true });
  }

  const notification = payload.record;
  const { data: devices, error } = await admin
    .from("device_push_tokens")
    .select("expo_push_token")
    .eq("user_id", notification.recipient_id);

  if (error) {
    console.error("Could not load push tokens", error.message);
    return Response.json({ error: "Could not load device tokens" }, { status: 500 });
  }

  if (!devices?.length) {
    return Response.json({ sent: 0, reason: "No registered devices" });
  }

  const messages = devices.map((device) => ({
    to: device.expo_push_token,
    sound: "default",
    title: notification.title,
    body: notification.body,
    priority: "high",
    channelId: "default",
    data: {
      notificationId: notification.id,
      notificationType: notification.notification_type,
      shipmentId: notification.related_shipment_id,
      returnId: notification.related_return_id,
    },
  }));

  const response = await fetch("https://exp.host/--/api/v2/push/send", {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Accept-Encoding": "gzip, deflate",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(messages),
  });

  const result = await response.json();
  if (!response.ok) {
    console.error("Expo push service rejected the request", response.status);
    return Response.json({ error: "Push provider request failed" }, { status: 502 });
  }

  return Response.json({ sent: messages.length, result });
});
