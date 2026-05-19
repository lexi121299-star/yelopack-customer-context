create extension if not exists vector;
create extension if not exists pgcrypto;

create table if not exists customers (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  name text not null,
  profile jsonb not null default '{}',
  created_at timestamptz not null default now(),
  constraint customers_org_id_id_unique unique (org_id, id)
);

create table if not exists customer_memories (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null,
  customer_id uuid not null,
  kind text not null default 'note',
  content text not null,
  metadata jsonb not null default '{}',
  embedding vector(1536),
  created_at timestamptz not null default now(),
  constraint customer_memories_org_customer_fk
    foreign key (org_id, customer_id)
    references customers (org_id, id)
    on delete cascade
);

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

create table if not exists ai_session_reviews (
  id uuid primary key default gen_random_uuid(),
  session_id text not null,
  message_id text not null,
  chat_id text,
  customer_id text,
  timestamp timestamptz,
  scene_id text,
  action_id text,
  handoff boolean not null default false,
  handoff_reason text not null default '',
  query_tool_called boolean not null default false,
  query_tool_success boolean,
  used_tools jsonb not null default '[]',
  fabrication_risk boolean not null default false,
  exposed_internal_reasoning boolean not null default false,
  rule_compliance_status text not null default 'ok',
  review_status text not null default 'unreviewed',
  reviewer text,
  review_note text not null default '',
  issue_type text,
  rule_refs jsonb not null default '[]',
  workflow_ref text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint ai_session_reviews_session_message_unique
    unique (session_id, message_id),
  constraint ai_session_reviews_review_status_check
    check (
      review_status in (
        'unreviewed',
        'false_positive',
        'confirmed_issue',
        'needs_followup'
      )
    )
);

create index if not exists customer_memories_scope_idx
on customer_memories (org_id, customer_id, created_at desc);

create index if not exists customer_memories_embedding_idx
on customer_memories
using hnsw (embedding vector_cosine_ops);

create index if not exists ai_audit_logs_scope_idx
on ai_audit_logs (org_id, customer_id, created_at desc);

create index if not exists ai_session_reviews_status_idx
on ai_session_reviews (review_status, updated_at desc);

create index if not exists ai_session_reviews_session_idx
on ai_session_reviews (session_id, message_id);

create index if not exists ai_session_reviews_risk_idx
on ai_session_reviews (
  fabrication_risk,
  exposed_internal_reasoning,
  rule_compliance_status
);

create or replace function search_customer_memories(
  p_org_id uuid,
  p_customer_id uuid,
  p_query_embedding vector(1536),
  p_match_count int default 8
)
returns table (
  id uuid,
  content text,
  metadata jsonb,
  similarity float,
  created_at timestamptz
)
language sql
stable
as $$
  select
    cm.id,
    cm.content,
    cm.metadata,
    1 - (cm.embedding <=> p_query_embedding) as similarity,
    cm.created_at
  from customer_memories cm
  where cm.org_id = p_org_id
    and cm.customer_id = p_customer_id
    and cm.embedding is not null
  order by cm.embedding <=> p_query_embedding
  limit p_match_count;
$$;
