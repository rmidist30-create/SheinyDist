-- Avoid calling private.current_app_role() from the profile trigger.
-- The trigger checks the caller's own profile directly, preserving the same
-- protections while avoiding private-schema permission errors in PostgREST.
create or replace function public.protect_profile_role()
returns trigger
language plpgsql
set search_path = ''
as $function$
declare
  caller_is_active_admin boolean := false;
begin
  if (select auth.uid()) is not null then
    if new.role is distinct from old.role then
      raise exception 'Changing account role is not allowed';
    end if;

    select exists (
      select 1
      from public.profiles p
      where p.id = (select auth.uid())
        and p.role = 'admin'::public.app_role
        and p.is_active = true
    ) into caller_is_active_admin;

    if not caller_is_active_admin
       and new.is_active is distinct from old.is_active then
      raise exception 'Only an active administrator can change account activation';
    end if;
  end if;

  return new;
end;
$function$;
