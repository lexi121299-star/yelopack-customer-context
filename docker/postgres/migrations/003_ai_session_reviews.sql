create extension if not exists pgcrypto;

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
