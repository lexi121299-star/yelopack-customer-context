const { Client } = require('pg');

const databaseUrl = process.env.DATABASE_URL || 'postgresql://app_user:app_password@localhost:5432/customer_context';
const sourcePrefix = process.env.AUDIT_DEMO_SOURCE_PREFIX || 'audit-dashboard-demo-';

async function main() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  try {
    await client.query('begin');

    const customersResult = await client.query(
      `select id, org_id, name, profile->>'source' as source
       from customers
       where profile->>'source' like $1
       order by created_at desc`,
      [`${sourcePrefix}%`]
    );

    const customers = customersResult.rows;
    if (customers.length === 0) {
      await client.query('commit');
      console.log(JSON.stringify({
        deleted: false,
        source_prefix: sourcePrefix,
        customer_count: 0,
        audit_log_count: 0,
        memory_count: 0,
        message: '没有找到可清理的 audit dashboard demo 数据。',
      }, null, 2));
      return;
    }

    const customerIds = customers.map((row) => row.id);
    const orgIds = [...new Set(customers.map((row) => row.org_id))];

    const auditCountResult = await client.query(
      `select count(*)::int as count
       from ai_audit_logs
       where customer_id = any($1::uuid[])`,
      [customerIds]
    );

    const memoryCountResult = await client.query(
      `select count(*)::int as count
       from customer_memories
       where customer_id = any($1::uuid[])`,
      [customerIds]
    );

    const auditLogCount = auditCountResult.rows[0].count;
    const memoryCount = memoryCountResult.rows[0].count;

    await client.query(
      `delete from ai_audit_logs
       where customer_id = any($1::uuid[])`,
      [customerIds]
    );

    await client.query(
      `delete from customer_memories
       where customer_id = any($1::uuid[])`,
      [customerIds]
    );

    await client.query(
      `delete from customers
       where id = any($1::uuid[])`,
      [customerIds]
    );

    await client.query('commit');

    console.log(JSON.stringify({
      deleted: true,
      source_prefix: sourcePrefix,
      org_ids: orgIds,
      customer_count: customers.length,
      audit_log_count: auditLogCount,
      memory_count: memoryCount,
      customers: customers.map((row) => ({
        id: row.id,
        org_id: row.org_id,
        name: row.name,
        source: row.source,
      })),
    }, null, 2));
  } catch (error) {
    await client.query('rollback');
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
