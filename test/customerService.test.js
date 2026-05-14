const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { CustomerService } = require("../src/services/customerService");
const { REDACTED_EMAIL, REDACTED_PHONE } = require("../src/redaction");

function createService(pool) {
  return new CustomerService(pool, {
    embeddingDimension: 2,
    defaultMatchCount: 8,
    maxMatchCount: 20,
  });
}

function createFakePool() {
  const customers = [];
  const memories = [];
  const auditLogs = [];

  return {
    customers,
    memories,
    auditLogs,
    async query(sql, params = []) {
      const normalizedSql = sql.replace(/\s+/g, " ").trim();

      if (normalizedSql === "select 1") {
        return { rows: [{ "?column?": 1 }] };
      }

      if (normalizedSql.includes("insert into customers")) {
        const [orgId, name, profileJson] = params;
        const customer = {
          id: randomUUID(),
          org_id: orgId,
          name,
          profile: JSON.parse(profileJson),
          created_at: new Date().toISOString(),
        };
        customers.push(customer);
        return { rows: [customer] };
      }

      if (normalizedSql.includes("insert into ai_audit_logs")) {
        const [
          orgId,
          customerId,
          userId,
          sessionId,
          action,
          model,
          promptHash,
          responseHash,
          redactionSummaryJson,
          retrievedMemoryIds,
          status,
          errorCode,
          errorMessage,
        ] = params;
        const auditLog = {
          id: randomUUID(),
          org_id: orgId,
          customer_id: customerId,
          user_id: userId,
          session_id: sessionId,
          action,
          model,
          prompt_hash: promptHash,
          response_hash: responseHash,
          redaction_summary: JSON.parse(redactionSummaryJson),
          retrieved_memory_ids: retrievedMemoryIds,
          status,
          error_code: errorCode,
          error_message: errorMessage,
          created_at: new Date().toISOString(),
        };
        auditLogs.push(auditLog);
        return { rows: [auditLog] };
      }

      if (normalizedSql.includes("from customers")) {
        const [orgId, customerId] = params;
        const customer = customers.find(
          (item) => item.org_id === orgId && item.id === customerId
        );
        return { rows: customer ? [customer] : [] };
      }

      if (normalizedSql.includes("insert into customer_memories")) {
        const [orgId, customerId, kind, content, metadataJson] = params;
        const memory = {
          id: randomUUID(),
          org_id: orgId,
          customer_id: customerId,
          kind,
          content,
          metadata: JSON.parse(metadataJson),
          created_at: new Date().toISOString(),
        };
        memories.push(memory);
        return { rows: [memory] };
      }

      if (normalizedSql.includes("from search_customer_memories")) {
        const [orgId, customerId, _queryEmbedding, matchCount] = params;
        return {
          rows: memories
            .filter(
              (item) => item.org_id === orgId && item.customer_id === customerId
            )
            .slice(0, matchCount)
            .map((item) => ({
              id: item.id,
              content: item.content,
              metadata: item.metadata,
              similarity: 1,
              created_at: item.created_at,
            })),
        };
      }

      if (normalizedSql.includes("from customer_memories")) {
        const [orgId, customerId, limit] = params;
        return {
          rows: memories
            .filter(
              (item) => item.org_id === orgId && item.customer_id === customerId
            )
            .slice(0, limit),
        };
      }

      throw new Error(`Unhandled SQL in fake pool: ${normalizedSql}`);
    },
  };
}

test("createCustomer keeps raw profile values outside agent context", async () => {
  const pool = createFakePool();
  const service = createService(pool);
  const orgId = randomUUID();

  const customer = await service.createCustomer({
    org_id: orgId,
    name: "Alice",
    profile: {
      phone: "13800000000",
      email: "alice@example.com",
      city: "Shanghai",
    },
  });

  assert.equal(customer.profile.phone, "13800000000");
  assert.equal(customer.profile.email, "alice@example.com");
  assert.equal(pool.customers[0].profile.phone, "13800000000");
  assert.equal(pool.customers[0].profile.email, "alice@example.com");
  assert.equal(pool.auditLogs.length, 1);
  assert.equal(pool.auditLogs[0].action, "create_customer");
  assert.equal(pool.auditLogs[0].model, "yelopack_v1");
  assert.equal(pool.auditLogs[0].customer_id, customer.id);
  assert.deepEqual(pool.auditLogs[0].redaction_summary, {
    stored_raw_profile_fields: ["phone", "email"],
    memory_redaction_applied: false,
  });
});

test("appendCustomerMemory stores redacted content and does not restore placeholders", async () => {
  const pool = createFakePool();
  const service = createService(pool);
  const orgId = randomUUID();
  const customer = await service.createCustomer({
    org_id: orgId,
    name: "Bob",
    profile: {},
  });

  const redactedMemory = await service.appendCustomerMemory({
    org_id: orgId,
    customer_id: customer.id,
    kind: "note",
    content: "Phone 13800000000, email bob@example.com.",
    metadata: {
      source: "agent",
      contact_email: "bob@example.com",
    },
  });

  assert.equal(
    redactedMemory.content,
    `Phone ${REDACTED_PHONE}, email ${REDACTED_EMAIL}.`
  );
  assert.equal(pool.memories[0].content.includes("13800000000"), false);
  assert.equal(pool.memories[0].content.includes("bob@example.com"), false);
  assert.equal(pool.memories[0].metadata.contact_email, REDACTED_EMAIL);
  assert.equal(pool.auditLogs.at(-1).action, "append_customer_memory");
  assert.equal(
    pool.auditLogs.at(-1).redaction_summary.stored_memory_id,
    redactedMemory.id
  );
  assert.equal(pool.auditLogs.at(-1).redaction_summary.content_redacted, true);
  assert.equal(pool.auditLogs.at(-1).redaction_summary.metadata_redacted, true);

  const placeholderMemory = await service.appendCustomerMemory({
    org_id: orgId,
    customer_id: customer.id,
    kind: "note",
    content: "Phone [PHONE_1], email [EMAIL_1].",
    metadata: {
      placeholder_map: {
        "[PHONE_1]": "13900000000",
        "[EMAIL_1]": "placeholder@example.com",
      },
    },
  });

  assert.equal(placeholderMemory.content, "Phone [PHONE_1], email [EMAIL_1].");
  assert.equal(pool.memories[1].content, "Phone [PHONE_1], email [EMAIL_1].");
  assert.equal(
    pool.memories[1].metadata.placeholder_map["[PHONE_1]"],
    REDACTED_PHONE
  );
  assert.equal(
    pool.memories[1].metadata.placeholder_map["[EMAIL_1]"],
    REDACTED_EMAIL
  );
  assert.equal(pool.auditLogs.at(-1).action, "append_customer_memory");
  assert.equal(
    pool.auditLogs.at(-1).redaction_summary.stored_memory_id,
    placeholderMemory.id
  );
});

test("getAgentCustomerContext redacts raw customer profile and legacy raw memories", async () => {
  const pool = createFakePool();
  const service = createService(pool);
  const orgId = randomUUID();
  const customer = await service.createCustomer({
    org_id: orgId,
    name: "Carol",
    profile: {
      phone: "13800000000",
      backup_phone: 13900000000,
      email: "carol@example.com",
      city: "Shanghai",
    },
  });

  pool.memories.push({
    id: randomUUID(),
    org_id: orgId,
    customer_id: customer.id,
    kind: "note",
    content: "Legacy phone 13800000000 and email carol@example.com.",
    metadata: {
      source: "legacy-import",
      contact: "carol@example.com",
    },
    created_at: new Date().toISOString(),
  });

  const context = await service.getAgentCustomerContext({
    org_id: orgId,
    customer_id: customer.id,
    memory_limit: 5,
  });
  const serializedContext = JSON.stringify(context);

  assert.equal(context.customer.profile.phone, REDACTED_PHONE);
  assert.equal(context.customer.profile.backup_phone, REDACTED_PHONE);
  assert.equal(context.customer.profile.email, REDACTED_EMAIL);
  assert.equal(context.customer.profile.city, "Shanghai");
  assert.equal(context.memories[0].content.includes("13800000000"), false);
  assert.equal(context.memories[0].metadata.contact, REDACTED_EMAIL);
  assert.equal(serializedContext.includes("13800000000"), false);
  assert.equal(serializedContext.includes("13900000000"), false);
  assert.equal(serializedContext.includes("carol@example.com"), false);
  assert.equal(pool.auditLogs.at(-1).action, "get_agent_customer_context");
  assert.deepEqual(pool.auditLogs.at(-1).retrieved_memory_ids, [
    pool.memories[0].id,
  ]);
  assert.equal(
    pool.auditLogs.at(-1).redaction_summary.retrieval_mode,
    "recent"
  );
  assert.equal(
    pool.auditLogs.at(-1).redaction_summary.returned_memory_count,
    1
  );
  assert.equal(
    pool.auditLogs.at(-1).redaction_summary.customer_profile_redacted,
    true
  );
  assert.equal(pool.auditLogs.at(-1).redaction_summary.memories_redacted, true);
});
