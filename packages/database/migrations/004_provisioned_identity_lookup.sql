create or replace function public.resolve_provisioned_user(p_oidc_subject text)
returns table (
  id uuid,
  tenant_id uuid,
  oidc_subject text,
  email text,
  display_name text,
  role text
)
language sql
security definer
stable
set search_path = pg_catalog, public
as $$
  select provisioned.id,
         provisioned.tenant_id,
         provisioned.oidc_subject,
         provisioned.email,
         provisioned.display_name,
         provisioned.role
    from public.users as provisioned
   where provisioned.oidc_subject = p_oidc_subject
   order by provisioned.tenant_id
   limit 2
$$;

create or replace function public.list_schedulable_tenants()
returns table (tenant_id uuid)
language sql
security definer
stable
set search_path = pg_catalog, public
as $$
  select distinct source.tenant_id
    from public.sources as source
   where source.enabled = true
     and source.health_status <> 'disabled'
   order by source.tenant_id
$$;

create or replace function public.list_queue_tenants(p_queue_name text)
returns table (tenant_id uuid)
language sql
security definer
stable
set search_path = pg_catalog, public
as $$
  select distinct job.tenant_id
    from public.search_jobs as job
   where job.queue_name = p_queue_name
     and job.status in ('queued','retrying','running')
   order by job.tenant_id
$$;

revoke all on function public.resolve_provisioned_user(text) from public;
revoke all on function public.list_schedulable_tenants() from public;
revoke all on function public.list_queue_tenants(text) from public;
