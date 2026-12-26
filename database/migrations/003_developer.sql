alter table public.memberships drop constraint if exists memberships_role_check;
alter table public.memberships add constraint memberships_role_check
  check (role in ('admin','customer','financier','developer'));
-- The API also requires an active developer record created by an Axon administrator.
