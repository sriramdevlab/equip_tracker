-- Apply before starting the role-aware application. Existing accounts require explicit provisioning.
alter table public.memberships add column role text
  check (role in ('admin','customer','financier'));
-- All equipment reads go through FastAPI to enforce live assignments and field selection.
drop policy if exists own_records on public.monitoring;
revoke select on public.monitoring from authenticated;
-- Set role='admin' only for verified Axon staff, scoped to tenant and user_id.
