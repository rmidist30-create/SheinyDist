-- Restrict client writes to the exact columns used by the mobile app.
revoke update on table public.notifications from authenticated;
grant update (read_at) on table public.notifications to authenticated;

revoke insert on table public.shipment_returns from authenticated;
grant insert (shipment_id, customer_id, reason, description, status)
  on table public.shipment_returns to authenticated;

drop policy if exists shipment_returns_customer_insert on public.shipment_returns;
create policy shipment_returns_customer_insert on public.shipment_returns
  for insert to authenticated
  with check (
    customer_id = (select auth.uid())
    and status = 'requested'
    and reviewed_by is null
    and reviewed_at is null
    and admin_note is null
    and rejection_reason is null
    and refunded_at is null
    and exists (
      select 1 from public.shipments s
      where s.id = shipment_returns.shipment_id
        and s.customer_id = (select auth.uid())
        and s.status in ('delivered'::public.shipment_status,
                         'delivery_failed'::public.shipment_status,
                         'returned'::public.shipment_status)
    )
  );

revoke insert on table public.courier_remittances from authenticated;
grant insert (courier_id, amount, currency, status, reference, notes)
  on public.courier_remittances to authenticated;

revoke update on table public.device_push_tokens from authenticated;
grant update (user_id, expo_push_token, platform, updated_at)
  on public.device_push_tokens to authenticated;
