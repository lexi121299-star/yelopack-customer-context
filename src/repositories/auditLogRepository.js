const AUDIT_DISPLAY_MODEL = "yelopack_v1";

function hasRedaction(summary) {
  if (!summary || typeof summary !== "object" || Array.isArray(summary)) {
    return false;
  }

  const booleanKeys = [
    "content_redacted",
    "metadata_redacted",
    "customer_profile_redacted",
    "memories_redacted",
    "memory_redaction_applied",
  ];
  if (booleanKeys.some((key) => summary[key] === true)) {
    return true;
  }

  if (typeof summary.masked_fields === "number") {
    return summary.masked_fields > 0;
  }

  const countKeys = ["email", "phone", "mobile", "cn_id", "bank_card"];
  if (countKeys.some((key) => Number(summary[key] || 0) > 0)) {
    return true;
  }

  const arrayKeys = ["masked_keys", "redacted_fields"];
  return arrayKeys.some((key) => {
    return Array.isArray(summary[key]) && summary[key].length > 0;
  });
}

function pickProfileValue(profile, keys) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return null;
  }

  for (const key of keys) {
    const value = profile[key];
    if (typeof value === "string" && value.trim() !== "") {
      return value.trim();
    }
  }

  return null;
}

function mapCustomer(row) {
  const profile = row.customer_profile || {};

  return {
    name: row.customer_name,
    phone: pickProfileValue(profile, [
      "phone",
      "mobile",
      "tel",
      "telephone",
      "contact_phone",
    ]),
    address: pickProfileValue(profile, [
      "address",
      "shipping_address",
      "delivery_address",
      "city",
    ]),
    profile,
  };
}

function mapAuditLog(row) {
  const retrievedMemoryIds = row.retrieved_memory_ids || [];
  const redactionSummary = row.redaction_summary || {};

  return {
    id: row.id,
    org_id: row.org_id,
    customer_id: row.customer_id,
    user_id: row.user_id,
    session_id: row.session_id,
    action: row.action,
    model: AUDIT_DISPLAY_MODEL,
    prompt_hash: row.prompt_hash,
    response_hash: row.response_hash,
    redaction_summary: redactionSummary,
    retrieved_memory_ids: retrievedMemoryIds,
    retrieved_memory_count:
      row.retrieved_memory_count === undefined
        ? retrievedMemoryIds.length
        : Number(row.retrieved_memory_count),
    has_redaction: hasRedaction(redactionSummary),
    status: row.status,
    error_code: row.error_code,
    error_message: row.error_message,
    created_at: row.created_at,
    customer: mapCustomer(row),
  };
}

function mapMemorySummary(row) {
  return {
    id: row.id,
    org_id: row.org_id,
    customer_id: row.customer_id,
    kind: row.kind,
    content: row.content,
    metadata: row.metadata,
    created_at: row.created_at,
  };
}

function buildAuditWhere(filters) {
  const conditions = [];
  const values = [];

  function add(condition, ...conditionValues) {
    let indexedCondition = condition;
    for (const value of conditionValues) {
      values.push(value);
      indexedCondition = indexedCondition.replace("?", `$${values.length}`);
    }
    conditions.push(indexedCondition);
  }

  if (filters.status) {
    add("a.status = ?", filters.status);
  }
  if (filters.action) {
    add("a.action = ?", filters.action);
  }
  if (filters.orgId) {
    add("a.org_id = ?", filters.orgId);
  }
  if (filters.customerId) {
    add("a.customer_id = ?", filters.customerId);
  }
  if (filters.customerQuery) {
    const query = `%${filters.customerQuery.toLowerCase()}%`;
    add(
      "(lower(c.name) like ? or lower(c.profile::text) like ?)",
      query,
      query
    );
  }
  if (filters.sessionId) {
    add("a.session_id = ?", filters.sessionId);
  }
  if (filters.from) {
    add("a.created_at >= ?", filters.from);
  }
  if (filters.to) {
    add("a.created_at <= ?", filters.to);
  }

  return {
    clause: conditions.length > 0 ? `where ${conditions.join(" and ")}` : "",
    values,
  };
}

async function listAuditLogs(pool, filters) {
  const where = buildAuditWhere(filters);
  const limitIndex = where.values.length + 1;
  const offsetIndex = where.values.length + 2;

  const listResult = await pool.query(
    `
      select
        a.id,
        a.org_id,
        a.customer_id,
        a.user_id,
        a.session_id,
        a.action,
        a.model,
        a.prompt_hash,
        a.response_hash,
        a.redaction_summary,
        a.retrieved_memory_ids,
        coalesce(array_length(a.retrieved_memory_ids, 1), 0) as retrieved_memory_count,
        a.status,
        a.error_code,
        a.error_message,
        a.created_at,
        c.name as customer_name,
        c.profile as customer_profile
      from ai_audit_logs a
      join customers c on c.org_id = a.org_id and c.id = a.customer_id
      ${where.clause}
      order by a.created_at desc
      limit $${limitIndex}
      offset $${offsetIndex}
    `,
    [...where.values, filters.limit, filters.offset]
  );

  const countResult = await pool.query(
    `
      select count(*)::int as total
      from ai_audit_logs a
      join customers c on c.org_id = a.org_id and c.id = a.customer_id
      ${where.clause}
    `,
    where.values
  );

  return {
    items: listResult.rows.map(mapAuditLog),
    total: Number(countResult.rows[0].total),
  };
}

async function findAuditLogById(pool, id) {
  const result = await pool.query(
    `
      select
        a.id,
        a.org_id,
        a.customer_id,
        a.user_id,
        a.session_id,
        a.action,
        a.model,
        a.prompt_hash,
        a.response_hash,
        a.redaction_summary,
        a.retrieved_memory_ids,
        coalesce(array_length(a.retrieved_memory_ids, 1), 0) as retrieved_memory_count,
        a.status,
        a.error_code,
        a.error_message,
        a.created_at,
        c.name as customer_name,
        c.profile as customer_profile
      from ai_audit_logs a
      join customers c on c.org_id = a.org_id and c.id = a.customer_id
      where a.id = $1
    `,
    [id]
  );

  return result.rows[0] ? mapAuditLog(result.rows[0]) : null;
}

async function listRetrievedMemories(pool, auditLog) {
  if (auditLog.retrieved_memory_ids.length === 0) {
    return [];
  }

  const result = await pool.query(
    `
      select id, org_id, customer_id, kind, content, metadata, created_at
      from customer_memories
      where org_id = $1
        and customer_id = $2
        and id = any($3::uuid[])
      order by array_position($3::uuid[], id)
    `,
    [auditLog.org_id, auditLog.customer_id, auditLog.retrieved_memory_ids]
  );

  return result.rows.map(mapMemorySummary);
}

module.exports = {
  findAuditLogById,
  listAuditLogs,
  listRetrievedMemories,
};
