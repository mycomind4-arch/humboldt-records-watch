create table if not exists search_run_observations (
  tenant_id uuid not null references tenants(id) on delete cascade,
  search_run_id uuid not null references search_runs(id) on delete cascade,
  observation_id uuid not null references raw_observations(id) on delete cascade,
  linked_at timestamptz not null default now(),
  primary key (search_run_id, observation_id)
);

alter table search_run_observations enable row level security;
create policy search_run_observations_tenant_policy on search_run_observations
  using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid)
  with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);

create index search_run_observations_observation_idx on search_run_observations (tenant_id, observation_id, linked_at desc);
