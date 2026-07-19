drop trigger if exists audit_events_immutable on audit_events;
drop function if exists reject_audit_event_mutation();
drop index if exists audit_events_tenant_sequence_idx;
alter table audit_events
  drop constraint if exists audit_events_tenant_hash_unique,
  drop constraint if exists audit_events_tenant_sequence_unique,
  drop constraint if exists audit_events_sequence_positive,
  drop constraint if exists audit_events_event_hash_format,
  drop constraint if exists audit_events_previous_hash_format,
  drop column if exists canonicalization_version,
  drop column if exists event_hash,
  drop column if exists previous_hash,
  drop column if exists sequence;
