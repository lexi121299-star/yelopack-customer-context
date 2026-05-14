const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");

const baseUrl = process.env.API_BASE_URL || "http://localhost:3000";
const embeddingDimension = Number(process.env.EMBEDDING_DIMENSION || 1536);

function makeEmbedding(seed) {
  return Array.from({ length: embeddingDimension }, (_item, index) => {
    return Number(Math.sin(index + seed).toFixed(6));
  });
}

async function request(method, path, body) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: body ? { "content-type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const payload = await response.json();
  return { response, payload };
}

async function expectOk(method, path, body, expectedStatus) {
  const result = await request(method, path, body);
  assert.equal(result.response.status, expectedStatus);
  return result.payload;
}

async function main() {
  const orgId = randomUUID();

  const created = await expectOk(
    "POST",
    "/customers",
    {
      org_id: orgId,
      name: "Smoke Test Customer",
      profile: {
        phone: "13800000000",
        city: "Shanghai",
        tags: ["vip", "renewal-risk"],
      },
    },
    201
  );

  assert.equal(created.customer.org_id, orgId);
  assert.equal(created.customer.name, "Smoke Test Customer");

  const customerId = created.customer.id;
  const fetched = await expectOk(
    "GET",
    `/customers/${customerId}?org_id=${orgId}`,
    undefined,
    200
  );
  assert.equal(fetched.customer.id, customerId);

  const embedding = makeEmbedding(1);
  const memory = await expectOk(
    "POST",
    "/customer-memories",
    {
      org_id: orgId,
      customer_id: customerId,
      kind: "note",
      content: "客户提到下个月可能续费，但对价格敏感。",
      metadata: {
        source: "smoke-test",
        importance: "high",
      },
      embedding,
    },
    201
  );
  assert.equal(memory.memory.customer_id, customerId);

  const search = await expectOk(
    "POST",
    "/customer-memories/search",
    {
      org_id: orgId,
      customer_id: customerId,
      query_embedding: embedding,
      match_count: 8,
    },
    200
  );
  assert.equal(search.items.length, 1);
  assert.equal(search.items[0].id, memory.memory.id);

  const semanticContext = await expectOk(
    "POST",
    "/agent/customer-context",
    {
      org_id: orgId,
      customer_id: customerId,
      query_embedding: embedding,
      match_count: 8,
    },
    200
  );
  assert.equal(semanticContext.customer.id, customerId);
  assert.equal(semanticContext.retrieval.mode, "semantic");
  assert.equal(semanticContext.memories.length, 1);
  assert.equal(semanticContext.memories[0].id, memory.memory.id);

  const recentContext = await expectOk(
    "POST",
    "/agent/customer-context",
    {
      org_id: orgId,
      customer_id: customerId,
      memory_limit: 5,
    },
    200
  );
  assert.equal(recentContext.customer.id, customerId);
  assert.equal(recentContext.retrieval.mode, "recent");
  assert.equal(recentContext.memories.length, 1);
  assert.equal(recentContext.memories[0].id, memory.memory.id);

  const wrongOrg = await request(
    "GET",
    `/customers/${customerId}?org_id=${randomUUID()}`
  );
  assert.equal(wrongOrg.response.status, 404);
  assert.equal(wrongOrg.payload.error.code, "CUSTOMER_NOT_FOUND");

  console.log("smoke test passed");
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
