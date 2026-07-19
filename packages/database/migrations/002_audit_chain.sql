alter table audit_events
  add column sequence bigint,
  add column previous_hash text,
  add column event_hash text,
  add column canonicalization_version text;

update audit_events
set sequence = ordered.event_sequence,
    previous_hash = repeat('0', 64),
    event_hash = encode(digest(audit_events.id::text, 'sha256'), 'hex'),
    canonicalization_version = 'records-watch-audit-v1'
from (
  select ae.id as event_id,
         row_number() over (partition by ae.tenant_id order by ae.occurred_at, ae.id) as event_sequence
  from audit_events ae
) ordered
where audit_events.id = ordered.event_id;

alter table audit_events
  alter column sequence set not null,
  alter column previous_hash set not null,
  alter column event_hash set not null,
  alter column canonicalization_version set not null,
  add constraint audit_events_previous_hash_format check (previous_hash ~ '^[a-f0-9]{64}$'),
  add constraint audit_events_event_hash_format check (event_hash ~ '^[a-f0-9]{64}$'),
  add constraint audit_events_sequence_positive check (sequence > 0),
  add constraint audit_events_tenant_sequence_unique unique (tenant_id, sequence),
  add constraint audit_events_tenant_hash_unique unique (tenant_id, event_hash);

create or replace function reject_audit_event_mutation() returns trigger language plpgsql as $$
begin
  raise exception 'audit_events is append-only';
end;
$$;

create trigger audit_events_immutable
before update or delete on audit_events
for each row execute function reject_audit_event_mutation();

create index audit_events_tenant_sequence_idx on audit_events (tenant_id, sequence);
