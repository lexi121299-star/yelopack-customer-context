const {
  customerNotFound,
  invalidArgument,
} = require("../errors");
const {
  insertCustomer,
  findCustomerByOrgAndId,
  insertCustomerMemory,
  listCustomerMemories,
  searchCustomerMemories,
} = require("../repositories/customerRepository");
const { insertAuditLog } = require("../repositories/auditWriteRepository");
const {
  normalizeEmbedding,
  normalizeJsonObject,
  normalizeLimit,
  normalizeMatchCount,
  requireMemoryKind,
  requireNonEmptyString,
  requireObject,
  requireUuid,
} = require("../validation");
const {
  redactCustomerForAgent,
  redactJson,
  redactMemoriesForAgent,
  redactText,
} = require("../redaction");

const AUDIT_MODEL = "yelopack_v1";
const SENSITIVE_PROFILE_KEYS = new Set([
  "email",
  "phone",
  "mobile",
  "telephone",
  "contact_email",
  "contact_phone",
  "backup_phone",
]);

function normalizeOptionalText(value, fieldName) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (typeof value !== "string") {
    throw invalidArgument(`${fieldName} must be a string`);
  }

  const normalized = value.trim();
  if (normalized === "") {
    return null;
  }

  if (normalized.length > 200) {
    throw invalidArgument(`${fieldName} must be 200 characters or fewer`);
  }

  return normalized;
}

function jsonChanged(before, after) {
  return JSON.stringify(before) !== JSON.stringify(after);
}

function collectSensitiveProfileFields(profile) {
  if (!profile || typeof profile !== "object" || Array.isArray(profile)) {
    return [];
  }

  return Object.keys(profile).filter((key) => {
    return SENSITIVE_PROFILE_KEYS.has(key.toLowerCase());
  });
}

class CustomerService {
  constructor(pool, options) {
    this.pool = pool;
    this.embeddingDimension = options.embeddingDimension;
    this.defaultMatchCount = options.defaultMatchCount;
    this.maxMatchCount = options.maxMatchCount;
  }

  async healthCheck() {
    await this.pool.query("select 1");
  }

  async createCustomer(input) {
    const body = requireObject(input, "request body");
    const userId = normalizeOptionalText(body.user_id, "user_id");
    const sessionId = normalizeOptionalText(body.session_id, "session_id");

    if (Object.prototype.hasOwnProperty.call(body, "id")) {
      throw invalidArgument("id cannot be specified by client");
    }

    const customer = {
      orgId: requireUuid(body.org_id, "org_id"),
      name: requireNonEmptyString(body.name, "name"),
      profile: normalizeJsonObject(body.profile, "profile"),
    };

    const created = await insertCustomer(this.pool, customer);
    await this.writeAuditLog({
      orgId: created.org_id,
      customerId: created.id,
      userId,
      sessionId,
      action: "create_customer",
      retrievedMemoryIds: [],
      redactionSummary: {
        stored_raw_profile_fields: collectSensitiveProfileFields(
          customer.profile
        ),
        memory_redaction_applied: false,
      },
    });

    return created;
  }

  async getCustomer(input) {
    const orgId = requireUuid(input.org_id, "org_id");
    const customerId = requireUuid(input.customer_id, "customer_id");

    const customer = await findCustomerByOrgAndId(
      this.pool,
      orgId,
      customerId
    );
    if (!customer) {
      throw customerNotFound();
    }

    return customer;
  }

  async appendCustomerMemory(input) {
    const body = requireObject(input, "request body");
    const userId = normalizeOptionalText(body.user_id, "user_id");
    const sessionId = normalizeOptionalText(body.session_id, "session_id");
    const orgId = requireUuid(body.org_id, "org_id");
    const customerId = requireUuid(body.customer_id, "customer_id");
    const rawContent = requireNonEmptyString(body.content, "content");
    const rawMetadata = normalizeJsonObject(body.metadata, "metadata");
    const redactedContent = redactText(rawContent);
    const redactedMetadata = redactJson(rawMetadata);
    const memory = {
      orgId,
      customerId,
      kind: requireMemoryKind(body.kind),
      content: redactedContent,
      metadata: redactedMetadata,
      embedding: normalizeEmbedding(
        body.embedding,
        "embedding",
        this.embeddingDimension
      ),
    };

    await this.ensureCustomerInOrg(orgId, customerId);

    const created = await insertCustomerMemory(this.pool, memory);
    await this.writeAuditLog({
      orgId,
      customerId,
      userId,
      sessionId,
      action: "append_customer_memory",
      retrievedMemoryIds: [],
      redactionSummary: {
        content_redacted: rawContent !== redactedContent,
        metadata_redacted: jsonChanged(rawMetadata, redactedMetadata),
        stored_memory_id: created.id,
      },
    });

    return created;
  }

  async searchCustomerMemories(input) {
    const body = requireObject(input, "request body");
    const orgId = requireUuid(body.org_id, "org_id");
    const customerId = requireUuid(body.customer_id, "customer_id");
    const search = {
      orgId,
      customerId,
      queryEmbedding: normalizeEmbedding(
        body.query_embedding,
        "query_embedding",
        this.embeddingDimension,
        { required: true }
      ),
      matchCount: normalizeMatchCount(
        body.match_count,
        this.defaultMatchCount,
        this.maxMatchCount
      ),
    };

    await this.ensureCustomerInOrg(orgId, customerId);

    const memories = await searchCustomerMemories(this.pool, search);
    return redactMemoriesForAgent(memories);
  }

  async getAgentCustomerContext(input) {
    const body = requireObject(input, "request body");
    const userId = normalizeOptionalText(body.user_id, "user_id");
    const sessionId = normalizeOptionalText(body.session_id, "session_id");
    const orgId = requireUuid(body.org_id, "org_id");
    const customerId = requireUuid(body.customer_id, "customer_id");
    const queryEmbedding = normalizeEmbedding(
      body.query_embedding,
      "query_embedding",
      this.embeddingDimension
    );

    const customer = await findCustomerByOrgAndId(
      this.pool,
      orgId,
      customerId
    );
    if (!customer) {
      throw customerNotFound();
    }

    if (queryEmbedding) {
      const matchCount = normalizeMatchCount(
        body.match_count,
        this.defaultMatchCount,
        this.maxMatchCount
      );
      const memories = await searchCustomerMemories(this.pool, {
        orgId,
        customerId,
        queryEmbedding,
        matchCount,
      });
      const redactedCustomer = redactCustomerForAgent(customer);
      const redactedMemories = redactMemoriesForAgent(memories);

      await this.writeAuditLog({
        orgId,
        customerId,
        userId,
        sessionId,
        action: "get_agent_customer_context",
        retrievedMemoryIds: memories.map((memory) => memory.id),
        redactionSummary: {
          customer_profile_redacted: jsonChanged(
            customer.profile || {},
            redactedCustomer.profile || {}
          ),
          memories_redacted: jsonChanged(memories, redactedMemories),
          retrieval_mode: "semantic",
          returned_memory_count: memories.length,
        },
      });

      return {
        customer: redactedCustomer,
        memories: redactedMemories,
        retrieval: {
          mode: "semantic",
          match_count: matchCount,
          returned_count: memories.length,
        },
      };
    }

    const memoryLimit = normalizeLimit(
      body.memory_limit,
      "memory_limit",
      this.defaultMatchCount,
      this.maxMatchCount
    );
    const memories = await listCustomerMemories(this.pool, {
      orgId,
      customerId,
      limit: memoryLimit,
    });
    const redactedCustomer = redactCustomerForAgent(customer);
    const redactedMemories = redactMemoriesForAgent(memories);

    await this.writeAuditLog({
      orgId,
      customerId,
      userId,
      sessionId,
      action: "get_agent_customer_context",
      retrievedMemoryIds: memories.map((memory) => memory.id),
      redactionSummary: {
        customer_profile_redacted: jsonChanged(
          customer.profile || {},
          redactedCustomer.profile || {}
        ),
        memories_redacted: jsonChanged(memories, redactedMemories),
        retrieval_mode: "recent",
        returned_memory_count: memories.length,
      },
    });

    return {
      customer: redactedCustomer,
      memories: redactedMemories,
      retrieval: {
        mode: "recent",
        memory_limit: memoryLimit,
        returned_count: memories.length,
      },
    };
  }

  async ensureCustomerInOrg(orgId, customerId) {
    const customer = await findCustomerByOrgAndId(this.pool, orgId, customerId);
    if (!customer) {
      throw customerNotFound();
    }
  }

  async writeAuditLog(input) {
    return insertAuditLog(this.pool, {
      ...input,
      model: AUDIT_MODEL,
      promptHash: null,
      responseHash: null,
      status: "success",
      errorCode: null,
      errorMessage: null,
    });
  }
}

module.exports = { CustomerService };
