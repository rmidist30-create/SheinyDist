-- Least-privilege column grants for mobile and admin workflows.
revoke update on table public.courier_remittances from authenticated;
grant update (status, received_at, received_by, rejection_reason, updated_at)
  on public.courier_remittances to authenticated;

revoke update on table public.shipment_returns from authenticated;
grant update (status, admin_note, rejection_reason, updated_at, reviewed_by, reviewed_at, refunded_at)
  on public.shipment_returns to authenticated;

revoke insert on table public.device_push_tokens from authenticated;
grant insert (user_id, expo_push_token, platform, updated_at)
  on public.device_push_tokens to authenticated;
