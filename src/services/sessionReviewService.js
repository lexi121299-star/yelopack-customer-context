const { invalidArgument } = require("../errors");
const {
  ensureSessionReviewsSchema,
  findSessionReview,
  listSessionReviewsForEntries,
  upsertSessionReview,
} = require("../repositories/sessionReviewRepository");

const REVIEW_STATUSES = new Set([
  "unreviewed",
  "false_positive",
  "confirmed_issue",
  "needs_followup",
]);

const ISSUE_TYPES = new Set([
  "fabrication_risk",
  "exposed_internal_reasoning",
  "tool_error",
  "handoff_issue",
  "rule_violation",
  "other",
]);

function normalizeRequiredText(value, fieldName, maxLength = 300) {
  if (typeof value !== "string") {
    throw invalidArgument(`${fieldName} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    throw invalidArgument(`${fieldName} is required`);
  }
  if (trimmed.length > maxLength) {
    throw invalidArgument(`${fieldName} must be ${maxLength} characters or fewer`);
  }

  return trimmed;
}

function normalizeOptionalText(value, fieldName, maxLength = 300) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw invalidArgument(`${fieldName} must be a string`);
  }

  const trimmed = value.trim();
  if (!trimmed) {
    return null;
  }
  if (trimmed.length > maxLength) {
    throw invalidArgument(`${fieldName} must be ${maxLength} characters or fewer`);
  }

  return trimmed;
}

function normalizeOptionalDateTime(value, fieldName) {
  const normalized = normalizeOptionalText(value, fieldName, 100);
  if (!normalized) {
    return null;
  }

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw invalidArgument(`${fieldName} must be a valid datetime`);
  }
  return date.toISOString();
}

function normalizeBoolean(value, fieldName, defaultValue = false) {
  if (value === undefined || value === null || value === "") {
    return defaultValue;
  }
  if (typeof value === "boolean") {
    return value;
  }

  throw invalidArgument(`${fieldName} must be a boolean`);
}

function normalizeNullableBoolean(value, fieldName) {
  if (value === undefined || value === null || value === "") {
    return null;
  }
  if (typeof value === "boolean") {
    return value;
  }

  throw invalidArgument(`${fieldName} must be a boolean or null`);
}

function normalizeStringArray(value, fieldName, maxItems = 20) {
  if (value === undefined || value === null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw invalidArgument(`${fieldName} must be an array`);
  }
  if (value.length > maxItems) {
    throw invalidArgument(`${fieldName} must include ${maxItems} items or fewer`);
  }

  return Array.from(
    new Set(
      value
        .map((item) => {
          if (typeof item !== "string") {
            throw invalidArgument(`${fieldName} items must be strings`);
          }
          return item.trim();
        })
        .filter(Boolean)
        .map((item) => {
          if (item.length > 120) {
            throw invalidArgument(`${fieldName} items must be 120 characters or fewer`);
          }
          return item;
        })
    )
  );
}

function normalizeReviewStatus(value) {
  const normalized = normalizeOptionalText(value, "review_status", 80) || "unreviewed";
  if (!REVIEW_STATUSES.has(normalized)) {
    throw invalidArgument(
      "review_status must be one of unreviewed, false_positive, confirmed_issue, needs_followup"
    );
  }
  return normalized;
}

function normalizeIssueType(value) {
  const normalized = normalizeOptionalText(value, "issue_type", 80);
  if (!normalized) {
    return null;
  }
  if (!ISSUE_TYPES.has(normalized)) {
    throw invalidArgument(
      "issue_type must be one of fabrication_risk, exposed_internal_reasoning, tool_error, handoff_issue, rule_violation, other"
    );
  }
  return normalized;
}

function normalizeReviewPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw invalidArgument("body must be an object");
  }

  return {
    session_id: normalizeRequiredText(body.session_id, "session_id"),
    message_id: normalizeRequiredText(body.message_id, "message_id"),
    chat_id: normalizeOptionalText(body.chat_id, "chat_id"),
    customer_id: normalizeOptionalText(body.customer_id, "customer_id"),
    timestamp: normalizeOptionalDateTime(body.timestamp, "timestamp"),
    scene_id: normalizeOptionalText(body.scene_id, "scene_id"),
    action_id: normalizeOptionalText(body.action_id, "action_id"),
    handoff: normalizeBoolean(body.handoff, "handoff"),
    handoff_reason: normalizeOptionalText(body.handoff_reason, "handoff_reason") || "",
    query_tool_called: normalizeBoolean(
      body.query_tool_called,
      "query_tool_called"
    ),
    query_tool_success: normalizeNullableBoolean(
      body.query_tool_success,
      "query_tool_success"
    ),
    used_tools: normalizeStringArray(body.used_tools, "used_tools"),
    fabrication_risk: normalizeBoolean(
      body.fabrication_risk,
      "fabrication_risk"
    ),
    exposed_internal_reasoning: normalizeBoolean(
      body.exposed_internal_reasoning,
      "exposed_internal_reasoning"
    ),
    rule_compliance_status:
      normalizeOptionalText(
        body.rule_compliance_status,
        "rule_compliance_status"
      ) || "ok",
    review_status: normalizeReviewStatus(body.review_status),
    reviewer: normalizeOptionalText(body.reviewer, "reviewer", 120),
    review_note: normalizeOptionalText(body.review_note, "review_note", 2_000) || "",
    issue_type: normalizeIssueType(body.issue_type),
    rule_refs: normalizeStringArray(body.rule_refs, "rule_refs"),
    workflow_ref: normalizeOptionalText(body.workflow_ref, "workflow_ref"),
  };
}

function getReviewSummary(review) {
  return {
    review_status: review ? review.review_status : "unreviewed",
    reviewer: review ? review.reviewer : null,
    issue_type: review ? review.issue_type : null,
    review_note: review ? review.review_note : "",
    review_updated_at: review ? review.updated_at : null,
  };
}

class SessionReviewService {
  constructor(pool) {
    this.pool = pool;
    this.schemaPromise = null;
  }

  async ensureSchema() {
    if (!this.schemaPromise) {
      this.schemaPromise = ensureSessionReviewsSchema(this.pool);
    }
    await this.schemaPromise;
  }

  async getReview(query) {
    const sessionId = normalizeRequiredText(query.session_id, "session_id");
    const messageId = normalizeRequiredText(query.message_id, "message_id");

    await this.ensureSchema();
    return {
      review: await findSessionReview(this.pool, {
        sessionId,
        messageId,
      }),
    };
  }

  async upsertReview(body) {
    const review = normalizeReviewPayload(body);

    await this.ensureSchema();
    return {
      review: await upsertSessionReview(this.pool, review),
    };
  }

  async attachReviewSummaries(items) {
    if (!items || items.length === 0) {
      return [];
    }

    await this.ensureSchema();
    const reviewMap = await listSessionReviewsForEntries(this.pool, items);
    return items.map((item) => ({
      ...item,
      ...getReviewSummary(reviewMap.get(`${item.session_id}:${item.message_id}`)),
    }));
  }
}

module.exports = {
  SessionReviewService,
  normalizeReviewPayload,
};
