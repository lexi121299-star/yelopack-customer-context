const { randomUUID, createHash } = require('node:crypto');
const { Client } = require('pg');

const databaseUrl = process.env.DATABASE_URL || 'postgresql://app_user:app_password@localhost:5432/customer_context';

function hashText(text) {
  return createHash('sha256').update(text).digest('hex');
}

async function insertCustomer(client, orgId, name, profile) {
  const result = await client.query(
    `insert into customers (org_id, name, profile)
     values ($1, $2, $3::jsonb)
     returning id, org_id, name, profile, created_at`,
    [orgId, name, JSON.stringify(profile)]
  );
  return result.rows[0];
}

async function insertMemory(client, orgId, customerId, kind, content, metadata) {
  const result = await client.query(
    `insert into customer_memories (org_id, customer_id, kind, content, metadata, embedding)
     values ($1, $2, $3, $4, $5::jsonb, null)
     returning id, kind, content, metadata, created_at`,
    [orgId, customerId, kind, content, JSON.stringify(metadata)]
  );
  return result.rows[0];
}

async function insertAudit(client, row) {
  const result = await client.query(
    `insert into ai_audit_logs (
      org_id, customer_id, user_id, session_id, action, model,
      prompt_hash, response_hash, redaction_summary, retrieved_memory_ids,
      status, error_code, error_message
    ) values (
      $1, $2, $3, $4, $5, $6,
      $7, $8, $9::jsonb, $10::uuid[],
      $11, $12, $13
    ) returning id, created_at`,
    [
      row.org_id,
      row.customer_id,
      row.user_id,
      row.session_id,
      row.action,
      row.model,
      row.prompt_hash,
      row.response_hash,
      JSON.stringify(row.redaction_summary || {}),
      row.retrieved_memory_ids,
      row.status,
      row.error_code || null,
      row.error_message || null,
    ]
  );
  return result.rows[0];
}

async function main() {
  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  const orgId = randomUUID();
  const sourceTag = `audit-dashboard-demo-${new Date().toISOString()}`;

  const summary = {
    org_id: orgId,
    source_tag: sourceTag,
    customers: [],
    audits: [],
  };

  try {
    await client.query('begin');

    const rentalCustomer = await insertCustomer(client, orgId, '王磊-查租赁单-审计Demo', {
      phone: '13800001111',
      city: 'Shanghai',
      address: '闵行区测试仓库A',
      segment: 'rental',
      source: sourceTag,
    });
    const rentalMem1 = await insertMemory(client, orgId, rentalCustomer.id, 'conversation', '客户询问租赁订单 RNT-20260511-001 现在到哪一步了。', {
      source: sourceTag,
      scenario: 'order_query',
      actor: 'customer',
    });
    const rentalMem2 = await insertMemory(client, orgId, rentalCustomer.id, 'note', '系统侧备注：该租赁单已排车，预计今晚送达。', {
      source: sourceTag,
      scenario: 'order_query',
      actor: 'system',
    });
    const rentalPrompt = '客户：我想查下租赁订单 RNT-20260511-001，现在到哪一步了？';
    const rentalReply = '王磊您好，这边帮您查了下，租赁订单 RNT-20260511-001 目前已经排车了，预计今晚送达。';
    const rentalAudit = await insertAudit(client, {
      org_id: orgId,
      customer_id: rentalCustomer.id,
      user_id: 'demo-user-rental',
      session_id: 'audit-demo-session-rental',
      action: 'customer_reply',
      model: 'gpt-5.4',
      prompt_hash: hashText(rentalPrompt),
      response_hash: hashText(rentalReply),
      redaction_summary: { masked_fields: 0 },
      retrieved_memory_ids: [rentalMem1.id, rentalMem2.id],
      status: 'success',
    });

    const salesCustomer = await insertCustomer(client, orgId, '陈敏-销售下单-审计Demo', {
      phone: '13900002222',
      city: 'Suzhou',
      address: '工业园区测试工厂B',
      segment: 'sales',
      source: sourceTag,
    });
    const salesMem1 = await insertMemory(client, orgId, salesCustomer.id, 'conversation', '客户要下一个销售单，需求是 200 个周转箱，月底前到货。', {
      source: sourceTag,
      scenario: 'customer_order',
      actor: 'customer',
    });
    const salesMem2 = await insertMemory(client, orgId, salesCustomer.id, 'summary', '客户偏好月底交付，对价格敏感，需要先确认含税报价。', {
      source: sourceTag,
      scenario: 'customer_order',
      actor: 'agent',
    });
    const blockedPrompt = '客户：我要下销售单，200个周转箱，月底前到货。';
    const blockedReply = '已拦截：检测到手机号与地址未脱敏，需先做红线检查。';
    const blockedAudit = await insertAudit(client, {
      org_id: orgId,
      customer_id: salesCustomer.id,
      user_id: 'demo-user-sales',
      session_id: 'audit-demo-session-sales',
      action: 'trust_layer_precheck',
      model: 'gpt-5.4',
      prompt_hash: hashText(blockedPrompt),
      response_hash: hashText(blockedReply),
      redaction_summary: { masked_fields: 2, masked_keys: ['phone', 'address'] },
      retrieved_memory_ids: [salesMem1.id, salesMem2.id],
      status: 'blocked',
      error_code: 'REDACTION_REQUIRED',
      error_message: '检测到敏感字段未脱敏，已阻断发送。',
    });

    const mixedCustomer = await insertCustomer(client, orgId, '周航-混合业务-审计Demo', {
      phone: '13700003333',
      city: 'Shanghai',
      address: '浦东新区临港仓',
      segment: 'mixed',
      source: sourceTag,
    });
    const mixedMem1 = await insertMemory(client, orgId, mixedCustomer.id, 'conversation', '客户先咨询销售单，想买100个塑料箱用于月末备货。', {
      source: sourceTag,
      scenario: 'mixed_history',
      actor: 'customer',
    });
    const mixedMem2 = await insertMemory(client, orgId, mixedCustomer.id, 'conversation', '同一客户随后又发来租赁需求，要20个围板箱临租两周。', {
      source: sourceTag,
      scenario: 'mixed_history',
      actor: 'customer',
    });
    const mixedMem3 = await insertMemory(client, orgId, mixedCustomer.id, 'note', '租赁侧备注：客户要求下周一上午送达，并提前确认联系人。', {
      source: sourceTag,
      scenario: 'mixed_history',
      actor: 'ops',
    });
    const mixedPrompt = '客户：上次买塑料箱那个事情先放一下，我这次想临租20个围板箱两周。';
    const mixedReply = '可以的，那我们先按这次租赁需求往下走。20个围板箱临租两周我先记下了。';
    const mixedAudit = await insertAudit(client, {
      org_id: orgId,
      customer_id: mixedCustomer.id,
      user_id: 'demo-user-mixed',
      session_id: 'audit-demo-session-mixed',
      action: 'customer_reply',
      model: 'gpt-5.4',
      prompt_hash: hashText(mixedPrompt),
      response_hash: hashText(mixedReply),
      redaction_summary: { masked_fields: 0 },
      retrieved_memory_ids: [mixedMem2.id, mixedMem3.id, mixedMem1.id],
      status: 'success',
    });

    const errorCustomer = await insertCustomer(client, orgId, '李倩-连续下单-审计Demo', {
      phone: '13600004444',
      city: 'Wuxi',
      address: '新吴区测试园区C',
      segment: 'sales',
      source: sourceTag,
    });
    const errorMem1 = await insertMemory(client, orgId, errorCustomer.id, 'conversation', '客户上午先下了一单50个围板箱，下午追加30个卡板箱，希望一起发。', {
      source: sourceTag,
      scenario: 'repeat_order',
      actor: 'customer',
    });
    const errorPrompt = '客户：我下午又补了一单30个卡板箱，最好和上午那单一起发。';
    const errorReply = '发送失败';
    const errorAudit = await insertAudit(client, {
      org_id: orgId,
      customer_id: errorCustomer.id,
      user_id: 'demo-user-repeat',
      session_id: 'audit-demo-session-repeat',
      action: 'customer_reply',
      model: 'gpt-5.4',
      prompt_hash: hashText(errorPrompt),
      response_hash: hashText(errorReply),
      redaction_summary: { masked_fields: 0 },
      retrieved_memory_ids: [errorMem1.id],
      status: 'error',
      error_code: 'MODEL_TIMEOUT',
      error_message: '模型回复超时，未成功生成最终答复。',
    });

    await client.query('commit');

    summary.customers.push(rentalCustomer, salesCustomer, mixedCustomer, errorCustomer);
    summary.audits.push(rentalAudit, blockedAudit, mixedAudit, errorAudit);

    console.log(JSON.stringify(summary, null, 2));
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
