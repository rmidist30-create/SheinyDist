-- Security hardening for authenticated profile and courier shipment updates.
-- Applied to Supabase project xavmazuebuqabzvzksru as migration
-- 20261214152748_harden_profile_and_courier_shipment_updates.

create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $function$
begin
  if (select auth.uid()) is not null
     and new.role is distinct from old.role then
    raise exception 'Changing account role is not allowed';
  end if;

  if (select auth.uid()) is not null
     and (select private.current_app_role()) is distinct from 'admin'::public.app_role
     and new.is_active is distinct from old.is_active then
    raise exception 'Only an active administrator can change account activation';
  end if;

  return new;
end;
$function$;

create or replace function public.protect_courier_shipment_update()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  v_role public.app_role;
begin
  if (select auth.uid()) is null then
    return new;
  end if;

  v_role := (select private.current_app_role());

  if v_role = 'courier'::public.app_role then
    if (to_jsonb(new) - array['status', 'updated_at'])
       is distinct from
       (to_jsonb(old) - array['status', 'updated_at']) then
      raise exception 'A courier can only update the shipment status';
    end if;

    if new.status = 'picked_up'::public.shipment_status then
      if old.status not in ('created'::public.shipment_status, 'pickup_scheduled'::public.shipment_status) then
        raise exception 'Invalid shipment status transition for courier';
      end if;
    elsif new.status = 'delivered'::public.shipment_status then
      if old.status <> 'out_for_delivery'::public.shipment_status then
        raise exception 'Invalid shipment status transition for courier';
      end if;
    elsif new.status is distinct from old.status then
      raise exception 'A courier cannot set this shipment status';
    end if;
  end if;

  return new;
end;
$function$;

drop trigger if exists protect_courier_shipment_update_before_update on public.shipments;
create trigger protect_courier_shipment_update_before_update
before update on public.shipments
for each row execute function public.protect_courier_shipment_update();
