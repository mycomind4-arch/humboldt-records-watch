create extension if not exists pgcrypto;

create table if not exists tenants (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table if not exists users (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  oidc_subject text not null,
  email text,
  display_name text,
  role text not null check (role in ('viewer','analyst','approver','source_admin','tenant_admin','system_operator')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, oidc_subject)
);

create table if not exists sources (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  name text not null,
  agency text not null,
  source_type text not null check (source_type in ('agenda','document_library')),
  base_url text not null,
  feed_url text,
  adapter_id text not null,
  adapter_version text not null,
  access_level text not null check (access_level in ('public','registration','paid','restricted')),
  health_status text not null check (health_status in ('healthy','degraded','blocked','disabled')),
  enabled boolean not null default true,
  crawl_policy jsonb not null,
  known_limitations jsonb not null default '[]'::jsonb,
  last_successful_run_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, name)
);

create table if not exists search_jobs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  queue_name text not null,
  normalized_query jsonb not null,
  intended_from timestamptz,
  intended_to timestamptz,
  schedule_occurrence timestamptz not null,
  idempotency_key text not null,
  status text not null check (status in ('queued','running','retrying','completed','dead_letter','cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  max_attempts integer not null default 5 check (max_attempts between 1 and 20),
  available_at timestamptz not null default now(),
  lease_owner text,
  lease_expires_at timestamptz,
  result jsonb,
  failure jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, idempotency_key)
);

create table if not exists search_runs (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  job_id uuid not null references search_jobs(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  adapter_version text not null,
  started_at timestamptz not null,
  completed_at timestamptz,
  status text not null check (status in ('completed','completed_with_gaps','no_results','blocked','rate_limited','authentication_required','payment_required','source_changed','parser_failed','network_failed','cancelled')),
  requested_parameters jsonb not null,
  result_count_reported integer check (result_count_reported is null or result_count_reported >= 0),
  result_count_captured integer not null default 0 check (result_count_captured >= 0),
  pages_expected integer check (pages_expected is null or pages_expected > 0),
  pages_retrieved integer not null default 0 check (pages_retrieved >= 0),
  documents_discovered integer not null default 0 check (documents_discovered >= 0),
  documents_captured integer not null default 0 check (documents_captured >= 0),
  coverage text not null check (coverage in ('complete','complete_with_limitations','partial','unknown','failed')),
  limitations jsonb not null default '[]'::jsonb,
  response_hashes jsonb not null default '[]'::jsonb,
  failure_evidence jsonb,
  created_at timestamptz not null default now()
);

create table if not exists raw_observations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  search_run_id uuid not null references search_runs(id) on delete cascade,
  external_id text,
  source_url text not null,
  retrieved_at timestamptz not null,
  raw_storage_key text not null,
  raw_sha256 text not null check (raw_sha256 ~ '^[a-f0-9]{64}$'),
  response_metadata jsonb not null,
  parser_version text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, source_id, raw_sha256, source_url)
);

create table if not exists document_captures (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  observation_id uuid not null references raw_observations(id) on delete cascade,
  parent_document_id uuid references document_captures(id),
  source_url text not null,
  source_filename text,
  detected_mime_type text not null,
  byte_size bigint not null check (byte_size >= 0),
  sha256 text not null check (sha256 ~ '^[a-f0-9]{64}$'),
  storage_key text not null,
  malware_status text not null check (malware_status in ('pending','clean','infected','scan_failed','unsupported')),
  captured_at timestamptz not null,
  unique (tenant_id, sha256, storage_key)
);

create table if not exists normalized_records (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  source_id uuid not null references sources(id) on delete cascade,
  external_id text,
  record_type text not null check (record_type in ('agenda_item','county_document')),
  natural_key text not null,
  current_observation_id uuid not null references raw_observations(id),
  normalized_data jsonb not null,
  normalized_hash text not null check (normalized_hash ~ '^[a-f0-9]{64}$'),
  first_observed_at timestamptz not null,
  last_observed_at timestamptz not null,
  unique (tenant_id, source_id, natural_key)
);

create table if not exists record_observations (
  tenant_id uuid not null references tenants(id) on delete cascade,
  normalized_record_id uuid not null references normalized_records(id) on delete cascade,
  observation_id uuid not null references raw_observations(id) on delete cascade,
  observed_at timestamptz not null,
  primary key (normalized_record_id, observation_id)
);

create table if not exists change_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  normalized_record_id uuid not null references normalized_records(id) on delete cascade,
  previous_observation_id uuid references raw_observations(id),
  current_observation_id uuid not null references raw_observations(id),
  change_type text not null check (change_type in ('new_record','field_changed','status_changed','attachment_added','document_replaced','not_returned','coverage_reduced')),
  materiality text not null check (materiality in ('informational','notable','high')),
  differences jsonb not null default '[]'::jsonb,
  detected_at timestamptz not null,
  unique (tenant_id, normalized_record_id, current_observation_id, change_type)
);

create table if not exists audit_events (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references tenants(id) on delete cascade,
  actor_id uuid,
  action text not null,
  target_type text not null,
  target_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  occurred_at timestamptz not null default now()
);

create or replace function reject_immutable_mutation() returns trigger language plpgsql as $$
begin
  raise exception '% is immutable', tg_table_name;
end;
$$;

create trigger raw_observations_immutable
before update or delete on raw_observations
for each row execute function reject_immutable_mutation();

create index if not exists search_jobs_claim_idx on search_jobs (tenant_id, queue_name, status, available_at);
create index if not exists search_runs_source_idx on search_runs (tenant_id, source_id, started_at desc);
create index if not exists change_events_detected_idx on change_events (tenant_id, detected_at desc);

alter table users enable row level security;
alter table sources enable row level security;
alter table search_jobs enable row level security;
alter table search_runs enable row level security;
alter table raw_observations enable row level security;
alter table document_captures enable row level security;
alter table normalized_records enable row level security;
alter table record_observations enable row level security;
alter table change_events enable row level security;
alter table audit_events enable row level security;

create policy users_tenant_policy on users using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy sources_tenant_policy on sources using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy search_jobs_tenant_policy on search_jobs using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy search_runs_tenant_policy on search_runs using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy raw_observations_tenant_policy on raw_observations using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy document_captures_tenant_policy on document_captures using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy normalized_records_tenant_policy on normalized_records using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy record_observations_tenant_policy on record_observations using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy change_events_tenant_policy on change_events using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
create policy audit_events_tenant_policy on audit_events using (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid) with check (tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid);
