function parseJsonArray(value) {
  if (Array.isArray(value)) {
    return value;
  }
  if (typeof value !== "string" || value.trim() === "") {
    return [];
  }

  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch (_error) {
    return [];
  }
}

function mapSessionReview(row) {
  if (!row) {
    return null;
  }

  return {
    id: row.id,
    session_id: row.session_id,
    message_id: row.message_id,
    chat_id: row.chat_id,
    customer_id: row.customer_id,
    timestamp: row.timestamp,
    scene_id: row.scene_id,
    action_id: row.action_id,
    handoff: row.handoff,
    handoff_reason: row.handoff_reason,
    query_tool_called: row.query_tool_called,
    query_tool_success: row.query_tool_success,
    used_tools: parseJsonArray(row.used_tools),
    fabrication_risk: row.fabrication_risk,
    exposed_internal_reasoning: row.exposed_internal_reasoning,
    rule_compliance_status: row.rule_compliance_status,
    review_status: row.review_status,
    reviewer: row.reviewer,
    review_note: row.review_note,
    issue_type: row.issue_type,
    rule_refs: parseJsonArray(row.rule_refs),
    workflow_ref: row.workflow_ref,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

async function ensureSessionReviewsSchema(pool) {
  await pool.query(`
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
  `);
}

async function findSessionReview(pool, keys) {
  const result = await pool.query(
    `
      select *
      from ai_session_reviews
      where session_id = $1
        and message_id = $2
    `,
    [keys.sessionId, keys.messageId]
  );

  return mapSessionReview(result.rows[0]);
}

async function listSessionReviewsForEntries(pool, entries) {
  if (entries.length === 0) {
    return new Map();
  }

  const sessionIds = entries.map((entry) => entry.session_id);
  const messageIds = entries.map((entry) => entry.message_id);
  const result = await pool.query(
    `
      select r.*
      from ai_session_reviews r
      join unnest($1::text[], $2::text[]) as wanted(session_id, message_id)
        on wanted.session_id = r.session_id
       and wanted.message_id = r.message_id
    `,
    [sessionIds, messageIds]
  );

  return new Map(
    result.rows.map((row) => [
      `${row.session_id}:${row.message_id}`,
      mapSessionReview(row),
    ])
  );
}

async function upsertSessionReview(pool, review) {
  const result = await pool.query(
    `
      insert into ai_session_reviews (
        session_id,
        message_id,
        chat_id,
        customer_id,
        timestamp,
        scene_id,
        action_id,
        handoff,
        handoff_reason,
        query_tool_called,
        query_tool_success,
        used_tools,
        fabrication_risk,
        exposed_internal_reasoning,
        rule_compliance_status,
        review_status,
        reviewer,
        review_note,
        issue_type,
        rule_refs,
        workflow_ref
      )
      values (
        $1,
        $2,
        $3,
        $4,
        $5,
        $6,
        $7,
        $8,
        $9,
        $10,
        $11,
        $12::jsonb,
        $13,
        $14,
        $15,
        $16,
        $17,
        $18,
        $19,
        $20::jsonb,
        $21
      )
      on conflict (session_id, message_id)
      do update set
        chat_id = excluded.chat_id,
        customer_id = excluded.customer_id,
        timestamp = excluded.timestamp,
        scene_id = excluded.scene_id,
        action_id = excluded.action_id,
        handoff = excluded.handoff,
        handoff_reason = excluded.handoff_reason,
        query_tool_called = excluded.query_tool_called,
        query_tool_success = excluded.query_tool_success,
        used_tools = excluded.used_tools,
        fabrication_risk = excluded.fabrication_risk,
        exposed_internal_reasoning = excluded.exposed_internal_reasoning,
        rule_compliance_status = excluded.rule_compliance_status,
        review_status = excluded.review_status,
        reviewer = excluded.reviewer,
        review_note = excluded.review_note,
        issue_type = excluded.issue_type,
        rule_refs = excluded.rule_refs,
        workflow_ref = excluded.workflow_ref,
        updated_at = now()
      returning *
    `,
    [
      review.session_id,
      review.message_id,
      review.chat_id,
      review.customer_id,
      review.timestamp,
      review.scene_id,
      review.action_id,
      review.handoff,
      review.handoff_reason,
      review.query_tool_called,
      review.query_tool_success,
      JSON.stringify(review.used_tools),
      review.fabrication_risk,
      review.exposed_internal_reasoning,
      review.rule_compliance_status,
      review.review_status,
      review.reviewer,
      review.review_note,
      review.issue_type,
      JSON.stringify(review.rule_refs),
      review.workflow_ref,
    ]
  );

  return mapSessionReview(result.rows[0]);
}

module.exports = {
  ensureSessionReviewsSchema,
  findSessionReview,
  listSessionReviewsForEntries,
  upsertSessionReview,
};
