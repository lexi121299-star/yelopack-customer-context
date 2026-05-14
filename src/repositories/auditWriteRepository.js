function mapAuditLog(row) {
  return {
    id: row.id,
    org_id: row.org_id,
    customer_id: row.customer_id,
    user_id: row.user_id,
    session_id: row.session_id,
    action: row.action,
    model: row.model,
    prompt_hash: row.prompt_hash,
    response_hash: row.response_hash,
    redaction_summary: row.redaction_summary,
    retrieved_memory_ids: row.retrieved_memory_ids || [],
    status: row.status,
    error_code: row.error_code,
    error_message: row.error_message,
    created_at: row.created_at,
  };
}

async function insertAuditLog(pool, input) {
  const result = await pool.query(
    `
      insert into ai_audit_logs (
        org_id,
        customer_id,
        user_id,
        session_id,
        action,
        model,
        prompt_hash,
        response_hash,
        redaction_summary,
        retrieved_memory_ids,
        status,
        error_code,
        error_message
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
        $9::jsonb,
        coalesce($10::uuid[], '{}'),
        $11,
        $12,
        $13
      )
      returning
        id,
        org_id,
        customer_id,
        user_id,
        session_id,
        action,
        model,
        prompt_hash,
        response_hash,
        redaction_summary,
        retrieved_memory_ids,
        status,
        error_code,
        error_message,
        created_at
    `,
    [
      input.orgId,
      input.customerId,
      input.userId || null,
      input.sessionId || null,
      input.action,
      input.model,
      input.promptHash || null,
      input.responseHash || null,
      JSON.stringify(input.redactionSummary || {}),
      input.retrievedMemoryIds || [],
      input.status,
      input.errorCode || null,
      input.errorMessage || null,
    ]
  );

  return mapAuditLog(result.rows[0]);
}

module.exports = { insertAuditLog };
