function mapCustomer(row) {
  return {
    id: row.id,
    org_id: row.org_id,
    name: row.name,
    profile: row.profile,
    created_at: row.created_at,
  };
}

function mapMemory(row) {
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

function mapMemorySearchItem(row) {
  return {
    id: row.id,
    content: row.content,
    metadata: row.metadata,
    similarity: row.similarity,
    created_at: row.created_at,
  };
}

function toVectorLiteral(values) {
  return `[${values.map((value) => Number(value).toString()).join(",")}]`;
}

async function insertCustomer(pool, customer) {
  const result = await pool.query(
    `
      insert into customers (org_id, name, profile)
      values ($1, $2, $3::jsonb)
      returning id, org_id, name, profile, created_at
    `,
    [customer.orgId, customer.name, JSON.stringify(customer.profile)]
  );

  return mapCustomer(result.rows[0]);
}

async function findCustomerByOrgAndId(pool, orgId, customerId) {
  const result = await pool.query(
    `
      select id, org_id, name, profile, created_at
      from customers
      where org_id = $1 and id = $2
    `,
    [orgId, customerId]
  );

  return result.rows[0] ? mapCustomer(result.rows[0]) : null;
}

async function insertCustomerMemory(pool, memory) {
  const result = await pool.query(
    `
      insert into customer_memories
        (org_id, customer_id, kind, content, metadata, embedding)
      values ($1, $2, $3, $4, $5::jsonb, $6::vector)
      returning id, org_id, customer_id, kind, content, metadata, created_at
    `,
    [
      memory.orgId,
      memory.customerId,
      memory.kind,
      memory.content,
      JSON.stringify(memory.metadata),
      memory.embedding ? toVectorLiteral(memory.embedding) : null,
    ]
  );

  return mapMemory(result.rows[0]);
}

async function searchCustomerMemories(pool, search) {
  const result = await pool.query(
    `
      select id, content, metadata, similarity, created_at
      from search_customer_memories($1, $2, $3::vector, $4)
    `,
    [
      search.orgId,
      search.customerId,
      toVectorLiteral(search.queryEmbedding),
      search.matchCount,
    ]
  );

  return result.rows.map(mapMemorySearchItem);
}

async function listCustomerMemories(pool, search) {
  const result = await pool.query(
    `
      select id, org_id, customer_id, kind, content, metadata, created_at
      from customer_memories
      where org_id = $1 and customer_id = $2
      order by created_at desc
      limit $3
    `,
    [search.orgId, search.customerId, search.limit]
  );

  return result.rows.map(mapMemory);
}

module.exports = {
  insertCustomer,
  findCustomerByOrgAndId,
  insertCustomerMemory,
  searchCustomerMemories,
  listCustomerMemories,
};
