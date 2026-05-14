begin;

create table if not exists ai_audit_logs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  customer_id uuid not null,
  user_id text,
  session_id text,
  action text not null,
  model text not null,
  prompt_hash text,
  response_hash text,
  redaction_summary jsonb not null default '{}',
  retrieved_memory_ids uuid[] not null default '{}',
  status text not null,
  error_code text,
  error_message text,
  created_at timestamptz not null default now(),
  constraint ai_audit_logs_status_check
    check (status in ('success', 'blocked', 'error')),
  constraint ai_audit_logs_org_customer_fk
    foreign key (org_id, customer_id)
    references customers (org_id, id)
    on delete cascade
);

create index if not exists ai_audit_logs_scope_idx
on ai_audit_logs (org_id, customer_id, created_at desc);

commit;
