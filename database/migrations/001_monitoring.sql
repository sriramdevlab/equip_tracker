create table public.memberships(
 tenant text not null, user_id uuid references auth.users on delete cascade,
 primary key(tenant,user_id)
);
create table public.monitoring(
 tenant text not null, factory text not null, machine text not null,
 kind text not null, id text not null, ts bigint not null, body jsonb not null,
 primary key(tenant,factory,machine,kind,id)
);
create index monitor_time on public.monitoring(tenant,factory,machine,kind,ts desc);
alter table public.memberships enable row level security;
alter table public.monitoring enable row level security;
revoke all on public.memberships,public.monitoring from anon,authenticated;
grant select on public.memberships,public.monitoring to authenticated;
grant all on public.memberships,public.monitoring to service_role;
create policy own_membership on public.memberships for select to authenticated using(user_id=auth.uid());
create policy own_records on public.monitoring for select to authenticated using(
 exists(select 1 from public.memberships m where m.tenant=monitoring.tenant and m.user_id=auth.uid()));
