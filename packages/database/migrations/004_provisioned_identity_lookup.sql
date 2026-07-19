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

revoke all on function public.resolve_provisioned_user(text) from public;
