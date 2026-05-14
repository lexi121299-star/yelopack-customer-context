const { auditLogNotFound, invalidArgument } = require("../errors");
const {
  findAuditLogById,
  listAuditLogs,
  listRetrievedMemories,
} = require("../repositories/auditLogRepository");
const { requireUuid } = require("../validation");

const AUDIT_STATUSES = new Set(["success", "blocked", "error"]);

function readSingleQueryValue(value, fieldName) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (Array.isArray(value)) {
    throw invalidArgument(`${fieldName} must be provided once`);
  }

  if (typeof value !== "string") {
    throw invalidArgument(`${fieldName} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function normalizeOptionalUuid(value, fieldName) {
  const normalized = readSingleQueryValue(value, fieldName);
  return normalized ? requireUuid(normalized, fieldName) : null;
}

function normalizeOptionalText(value, fieldName) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return null;
  }

  if (normalized.length > 200) {
    throw invalidArgument(`${fieldName} must be 200 characters or fewer`);
  }

  return normalized;
}

function normalizeStatus(value) {
  const normalized = readSingleQueryValue(value, "status");
  if (!normalized) {
    return null;
  }

  if (!AUDIT_STATUSES.has(normalized)) {
    throw invalidArgument("status must be one of success, blocked, error");
  }

  return normalized;
}

function normalizeDateTime(value, fieldName) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return null;
  }

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw invalidArgument(`${fieldName} must be a valid datetime`);
  }

  return date.toISOString();
}

function normalizeIntegerQuery(value, fieldName, defaultValue, options) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return defaultValue;
  }

  if (!/^\d+$/.test(normalized)) {
    throw invalidArgument(`${fieldName} must be an integer`);
  }

  const number = Number(normalized);
  if (number < options.min || number > options.max) {
    throw invalidArgument(
      `${fieldName} must be between ${options.min} and ${options.max}`
    );
  }

  return number;
}

class AuditLogService {
  constructor(pool, options = {}) {
    this.pool = pool;
    this.defaultLimit = options.defaultLimit || 50;
    this.maxLimit = options.maxLimit || 100;
    this.maxOffset = options.maxOffset || 100_000;
  }

  async listAuditLogs(query) {
    const from = normalizeDateTime(query.from, "from");
    const to = normalizeDateTime(query.to, "to");

    if (from && to && new Date(from) > new Date(to)) {
      throw invalidArgument("from must be earlier than or equal to to");
    }

    const filters = {
      status: normalizeStatus(query.status),
      action: normalizeOptionalText(query.action, "action"),
      orgId: normalizeOptionalUuid(query.org_id, "org_id"),
      customerId: normalizeOptionalUuid(query.customer_id, "customer_id"),
      customerQuery: normalizeOptionalText(query.customer, "customer"),
      sessionId: normalizeOptionalText(query.session_id, "session_id"),
      from,
      to,
      limit: normalizeIntegerQuery(query.limit, "limit", this.defaultLimit, {
        min: 1,
        max: this.maxLimit,
      }),
      offset: normalizeIntegerQuery(query.offset, "offset", 0, {
        min: 0,
        max: this.maxOffset,
      }),
    };

    const result = await listAuditLogs(this.pool, filters);
    return {
      items: result.items,
      total: result.total,
      limit: filters.limit,
      offset: filters.offset,
    };
  }

  async getAuditLogDetail(id) {
    const auditLogId = requireUuid(id, "id");
    const auditLog = await findAuditLogById(this.pool, auditLogId);

    if (!auditLog) {
      throw auditLogNotFound();
    }

    const retrievedMemories = await listRetrievedMemories(this.pool, auditLog);

    return {
      audit_log: auditLog,
      retrieved_memories: retrievedMemories,
    };
  }
}

module.exports = { AuditLogService };
