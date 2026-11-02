-- Admin UI asks a collector to re-publish its NetBox inventory on its next heartbeat.
alter table public.collectors add column refresh_requested boolean not null default false;
grant select (refresh_requested) on public.collectors to authenticated;
