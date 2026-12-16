-- Restore the backend service_role permissions required by the secure create-courier Edge Function.
-- This role is used only by trusted server-side code; no browser/mobile client receives this key.
grant select, update on table public.profiles to service_role;
