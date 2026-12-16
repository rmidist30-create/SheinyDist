-- Reproducible definitions for courier remittances, shipment returns,
-- in-app notifications, and device push tokens.
-- Safe to run against the already-provisioned SheinyDist database:
-- tables/indexes use IF NOT EXISTS; policies and notification triggers are
-- recreated to match the checked project definitions.

create table if not exists public.courier_remittances (
  id uuid primary key default gen_random_uuid(),
  courier_id uuid not null references public.profiles(id) on delete restrict,
  amount numeric not null check (amount > 0),
  currency text not null default 'MAD' check (currency = 'MAD'),
  status text not null default 'pending' check (status in ('pending','confirmed','rejected')),
  reference text,
  notes text,
  rejection_reason text,
  submitted_at timestamptz not null default now(),
  received_at timestamptz,
  received_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint courier_remittances_review_check check (
    (status = 'pending' and received_at is null and received_by is null and rejection_reason is null)
    or (status = 'confirmed' and received_at is not null and received_by is not null and rejection_reason is null)
    or (status = 'rejected' and received_at is null and received_by is not null
        and rejection_reason is not null and length(trim(rejection_reason)) > 0)
  )
);

create table if not exists public.shipment_returns (
  id uuid primary key default gen_random_uuid(),
  shipment_id uuid not null references public.shipments(id) on delete restrict,
  customer_id uuid not null references public.profiles(id) on delete restrict,
  reason text not null check (reason in (
    'damaged','wrong_item','missing_item','expired','not_as_described',
    'customer_error','changed_mind','product_reaction','other'
  )),
  description text,
  status text not null default 'requested'
    check (status in ('requested','accepted','pickup_scheduled','picked_up','received','inspected','refunded','rejected')),
  admin_note text,
  rejection_reason text,
  requested_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_by uuid references public.profiles(id),
  reviewed_at timestamptz,
  refunded_at timestamptz,
  constraint shipment_returns_rejection_reason_check check (
    status <> 'rejected' or nullif(trim(rejection_reason),'') is not null
  ),
  constraint shipment_returns_review_fields_check check (
    (status = 'requested' and reviewed_by is null and reviewed_at is null)
    or status <> 'requested'
  )
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  body text not null,
  notification_type text not null
    check (notification_type in ('shipment_status','shipment_assigned','pickup_request','return_request')),
  related_shipment_id uuid references public.shipments(id) on delete set null,
  related_return_id uuid references public.shipment_returns(id) on delete set null,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create table if not exists public.device_push_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  expo_push_token text not null unique,
  platform text not null check (platform in ('android','ios')),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists courier_remittances_courier_date_idx
  on public.courier_remittances(courier_id, submitted_at desc);
create index if not exists courier_remittances_status_date_idx
  on public.courier_remittances(status, submitted_at desc);
create index if not exists shipment_returns_customer_requested_idx
  on public.shipment_returns(customer_id, requested_at desc);
create index if not exists shipment_returns_shipment_idx
  on public.shipment_returns(shipment_id);
create index if not exists shipment_returns_status_requested_idx
  on public.shipment_returns(status, requested_at desc);
create unique index if not exists shipment_returns_one_open_per_shipment
  on public.shipment_returns(shipment_id)
  where status not in ('refunded','rejected');
create index if not exists notifications_recipient_created_idx
  on public.notifications(recipient_id, created_at desc);
create index if not exists notifications_unread_idx
  on public.notifications(recipient_id, created_at desc)
  where read_at is null;
create index if not exists device_push_tokens_user_idx
  on public.device_push_tokens(user_id);

alter table public.courier_remittances enable row level security;
alter table public.shipment_returns enable row level security;
alter table public.notifications enable row level security;
alter table public.device_push_tokens enable row level security;

grant select, insert, update on public.courier_remittances to authenticated;
grant select, insert, update on public.shipment_returns to authenticated;
grant select, update on public.notifications to authenticated;
grant select, insert, update, delete on public.device_push_tokens to authenticated;

drop policy if exists courier_remittances_admin_all on public.courier_remittances;
create policy courier_remittances_admin_all on public.courier_remittances
  for all to authenticated
  using ((select private.current_app_role()) = 'admin'::public.app_role)
  with check ((select private.current_app_role()) = 'admin'::public.app_role);
drop policy if exists courier_remittances_courier_read_own on public.courier_remittances;
create policy courier_remittances_courier_read_own on public.courier_remittances
  for select to authenticated
  using (courier_id = (select auth.uid())
    and (select private.current_app_role()) = 'courier'::public.app_role);
drop policy if exists courier_remittances_courier_insert_own on public.courier_remittances;
create policy courier_remittances_courier_insert_own on public.courier_remittances
  for insert to authenticated
  with check (
    courier_id = (select auth.uid())
    and (select private.current_app_role()) = 'courier'::public.app_role
    and status = 'pending' and received_at is null
    and received_by is null and rejection_reason is null
  );

drop policy if exists shipment_returns_read_related on public.shipment_returns;
create policy shipment_returns_read_related on public.shipment_returns
  for select to authenticated
  using (
    customer_id = (select auth.uid())
    or (select private.current_app_role()) = 'admin'::public.app_role
    or exists (
      select 1 from public.shipments s
      where s.id = shipment_returns.shipment_id
        and s.assigned_courier_id = (select auth.uid())
    )
  );
drop policy if exists shipment_returns_customer_insert on public.shipment_returns;
create policy shipment_returns_customer_insert on public.shipment_returns
  for insert to authenticated
  with check (
    customer_id = (select auth.uid())
    and status = 'requested'
    and reviewed_by is null and reviewed_at is null
    and exists (
      select 1 from public.shipments s
      where s.id = shipment_returns.shipment_id
        and s.customer_id = (select auth.uid())
        and s.status in ('delivered'::public.shipment_status,
                         'delivery_failed'::public.shipment_status,
                         'returned'::public.shipment_status)
    )
  );
drop policy if exists shipment_returns_admin_update on public.shipment_returns;
create policy shipment_returns_admin_update on public.shipment_returns
  for update to authenticated
  using ((select private.current_app_role()) = 'admin'::public.app_role)
  with check ((select private.current_app_role()) = 'admin'::public.app_role);

drop policy if exists notifications_read_own on public.notifications;
create policy notifications_read_own on public.notifications
  for select to authenticated using (recipient_id = (select auth.uid()));
drop policy if exists notifications_mark_own_read on public.notifications;
create policy notifications_mark_own_read on public.notifications
  for update to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

drop policy if exists device_push_tokens_read_own on public.device_push_tokens;
create policy device_push_tokens_read_own on public.device_push_tokens
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists device_push_tokens_insert_own on public.device_push_tokens;
create policy device_push_tokens_insert_own on public.device_push_tokens
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists device_push_tokens_update_own on public.device_push_tokens;
create policy device_push_tokens_update_own on public.device_push_tokens
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
drop policy if exists device_push_tokens_delete_own on public.device_push_tokens;
create policy device_push_tokens_delete_own on public.device_push_tokens
  for delete to authenticated using (user_id = (select auth.uid()));

create or replace function private.notify_shipment_changes()
returns trigger language plpgsql security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  if new.status is distinct from old.status and new.customer_id is not null then
    insert into public.notifications(recipient_id,title,body,notification_type,related_shipment_id)
    values(new.customer_id,'Mise à jour de votre colis',
      'Le colis ' || new.tracking_code || ' est maintenant : ' || new.status::text,
      'shipment_status',new.id);
  end if;
  if new.assigned_courier_id is not null
     and new.assigned_courier_id is distinct from old.assigned_courier_id then
    insert into public.notifications(recipient_id,title,body,notification_type,related_shipment_id)
    values(new.assigned_courier_id,'Nouveau colis attribué',
      'Le colis ' || new.tracking_code || ' vous a été attribué.',
      'shipment_assigned',new.id);
  end if;
  return new;
end;
$function$;

create or replace function private.notify_new_pickup_request()
returns trigger language plpgsql security definer
set search_path = 'pg_catalog', 'public'
as $function$
begin
  insert into public.notifications(recipient_id,title,body,notification_type)
  select p.id,'Nouvelle demande de collecte',
    'Une demande de collecte vient d’être créée à ' || coalesce(new.city,'ville non précisée') || '.',
    'pickup_request'
  from public.profiles p
  where p.role::text = 'admin' and p.is_active = true;
  return new;
end;
$function$;

create or replace function private.notify_new_return_request()
returns trigger language plpgsql security definer
set search_path = 'pg_catalog', 'public'
as $function$
declare v_code text;
begin
  select s.tracking_code into v_code
  from public.shipments s where s.id = new.shipment_id;
  insert into public.notifications(recipient_id,title,body,notification_type,related_shipment_id,related_return_id)
  select p.id,'Nouvelle demande de retour',
    'Une demande de retour a été reçue pour le colis ' || coalesce(v_code,'sans référence') || '.',
    'return_request',new.shipment_id,new.id
  from public.profiles p
  where p.role::text = 'admin' and p.is_active = true;
  return new;
end;
$function$;

drop trigger if exists trg_notify_shipment_changes on public.shipments;
create trigger trg_notify_shipment_changes
  after update of status, assigned_courier_id on public.shipments
  for each row execute function private.notify_shipment_changes();
drop trigger if exists trg_notify_pickup_request on public.pickup_requests;
create trigger trg_notify_pickup_request
  after insert on public.pickup_requests
  for each row execute function private.notify_new_pickup_request();
drop trigger if exists trg_notify_return_request on public.shipment_returns;
create trigger trg_notify_return_request
  after insert on public.shipment_returns
  for each row execute function private.notify_new_return_request();
