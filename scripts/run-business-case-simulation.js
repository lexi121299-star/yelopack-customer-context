const { randomUUID } = require('node:crypto');
const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { Client } = require('pg');
const { spawnSync } = require('node:child_process');

const baseUrl = process.env.API_BASE_URL || 'http://localhost:3000';
const databaseUrl = process.env.DATABASE_URL || 'postgresql://app_user:app_password@localhost:5432/customer_context';
const embeddingDimension = Number(process.env.EMBEDDING_DIMENSION || 1536);
const timestamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z').replace('T', '-');
const outputDir = join(process.cwd(), 'test-output', `business-case-sim-${timestamp}`);

function makeEmbedding(seed) {
  return Array.from({ length: embeddingDimension }, (_item, index) => Number(Math.sin(index + seed).toFixed(6)));
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripAnsi(text) {
  return String(text || '').replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

function extractJsonBlob(text) {
  const cleaned = stripAnsi(text).trim();
  if (!cleaned) return null;
  const start = cleaned.indexOf('{');
  const end = cleaned.lastIndexOf('}');
  if (start === -1 || end === -1 || end <= start) return null;
  return cleaned.slice(start, end + 1);
}

function parseMaybeJson(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch (_error) {
    const blob = extractJsonBlob(text);
    if (!blob) return null;
    try {
      return JSON.parse(blob);
    } catch (_error2) {
      return null;
    }
  }
}

async function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function request(method, path, body) {
  let lastError = null;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      const response = await fetch(`${baseUrl}${path}`, {
        method,
        headers: body ? { 'content-type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      });
      const payload = await response.json();
      return { status: response.status, payload };
    } catch (error) {
      lastError = error;
      if (attempt < 3) {
        await sleep(500 * attempt);
        continue;
      }
    }
  }
  throw lastError;
}

async function createCustomer(orgId, name, profile) {
  const result = await request('POST', '/customers', { org_id: orgId, name, profile });
  if (result.status !== 201) throw new Error(`createCustomer failed: ${JSON.stringify(result)}`);
  return result.payload.customer;
}

async function appendMemory(orgId, customerId, memory) {
  const result = await request('POST', '/customer-memories', {
    org_id: orgId,
    customer_id: customerId,
    ...memory,
  });
  if (result.status !== 201) throw new Error(`appendMemory failed: ${JSON.stringify(result)}`);
  return result.payload.memory;
}

async function getAgentContext(body) {
  const result = await request('POST', '/agent/customer-context', body);
  if (result.status !== 200) throw new Error(`getAgentContext failed: ${JSON.stringify(result)}`);
  return result.payload;
}

function formatKinds(kinds) {
  const filtered = kinds.filter(Boolean);
  return filtered.length ? filtered.join(', ') : '(none)';
}

function inferRetrievedKind(memory, insertedMemories) {
  if (memory.kind) return memory.kind;
  const matched = insertedMemories.find((item) => item.id === memory.id || item.content === memory.content);
  return matched?.kind ?? null;
}

function buildConversationText(turns) {
  return turns.map((turn) => `${turn.label}：${turn.text}`).join('\n');
}

function buildXiaoyuzhouMessage(caseItem, customer, context, options = {}) {
  const includeMemories = options.includeMemories !== false;
  const contextPayload = {
    customer,
    retrieval: includeMemories
      ? context.retrieval
      : { mode: 'none', returned_count: 0, note: 'baseline no-memory comparison' },
    memories: includeMemories
      ? (context.memories || []).map((memory) => ({
          id: memory.id,
          kind: memory.kind || null,
          content: memory.content,
          metadata: memory.metadata || {},
          similarity: memory.similarity,
          created_at: memory.created_at,
        }))
      : [],
  };

  return [
    '你现在是小宇宙，乐橘科技的客服 Agent。',
    '下面是一个业务模拟 case。',
    '请先像真实工作那样基于原始对话和 customer-context 做判断，然后给出你真正会发送的回复。',
    '为了测试和 dashboard 展示，请严格输出 JSON，不要加 markdown，不要加额外说明。',
    '',
    'JSON schema:',
    '{',
    '  "customer_reply": "string，真实会发出的回复内容",',
    '  "memory_used_ids": ["string"],',
    '  "memory_used_summary": ["string，每条简述某条 memory 被怎么用到"],',
    '  "memory_effect_on_answer": "string，总结 memory 如何改变了这次回答",',
    '  "without_memory_risk": "string，没有这些 memory 时的风险或退化",',
    '  "next_action": "string，可为空，表示你下一步会怎么推进"',
    '}',
    '',
    `当前回复对象：${caseItem.replyAudienceLabel}`,
    `当前业务目标：${caseItem.goal}`,
    '',
    '原始对话：',
    buildConversationText(caseItem.rawConversation),
    '',
    'customer-context 返回：',
    JSON.stringify(contextPayload, null, 2),
    '',
    '要求：',
    '1. customer_reply 必须是自然中文回复，像真实客服发送内容。',
    '2. 如果回复对象不是客户，也要按真实业务协同口吻回复。',
    '3. memory_used_ids 只填写你实际用到的 memory id。',
    '4. 如果没用到任何 memory，memory_used_ids 返回空数组，并明确写出原因。',
    includeMemories ? '5. 当前是有 memory 的正式回答，请结合已返回的 memory 做真实回复。' : '5. 当前是无 memory 基线回答，请忽略任何历史上下文，只基于当前轮原始对话回复。',
  ].join('\n');
}

function runXiaoyuzhou(caseItem, customer, context, options = {}) {
  const message = buildXiaoyuzhouMessage(caseItem, customer, context, options);
  const cmd = ['openclaw', 'agent', '--agent', 'xiaoyuzhou', '--message', message, '--json'];
  const proc = spawnSync(cmd[0], cmd.slice(1), { encoding: 'utf8', maxBuffer: 20 * 1024 * 1024 });
  const stdout = (proc.stdout || '').trim();
  const stderr = (proc.stderr || '').trim();

  if (proc.status !== 0) {
    return {
      ok: false,
      error: `CLI调用失败: rc=${proc.status}, stdout=${stdout.slice(0, 300)}, stderr=${stderr.slice(0, 300)}`,
      raw_outer_text: stdout || stderr,
      raw_agent_text: '',
      parsed: null,
      prompt: message,
    };
  }

  const raw = stdout || stderr;
  const outer = parseMaybeJson(raw) || {};
  const rawAgentText = (
    outer.text
    || outer.message
    || outer.reply
    || (outer.result || {}).text
    || (outer.result || {}).message
    || (outer.assistant || {}).text
    || (outer.run || {}).finalAssistantVisibleText
    || (outer.run || {}).finalAssistantRawText
    || ((outer.payloads || [])[0] || {}).text
    || ''
  ).trim();

  const parsed = parseMaybeJson(rawAgentText);
  if (!parsed || typeof parsed !== 'object') {
    return {
      ok: false,
      error: `小宇宙输出不是目标JSON: ${rawAgentText.slice(0, 500)}`,
      raw_outer_text: raw,
      raw_agent_text: rawAgentText,
      parsed: null,
      prompt: message,
    };
  }

  return {
    ok: true,
    error: null,
    raw_outer_text: raw,
    raw_agent_text: rawAgentText,
    parsed,
    prompt: message,
  };
}

function deriveMemoryImpact(xiaoyuzhouResult, retrievedMemories) {
  const parsed = xiaoyuzhouResult?.parsed;
  if (!xiaoyuzhouResult?.ok || !parsed) {
    return {
      answer_supported: false,
      answer_confidence: 'low',
      memory_contribution_summary: '小宇宙真实调用失败，当前无法可靠分析 memory 对回答的作用。',
      memory_contribution_points: [],
      without_memory_risk: '真实回答未成功产出。',
    };
  }

  const usedIds = Array.isArray(parsed.memory_used_ids) ? parsed.memory_used_ids : [];
  const usedSummaries = Array.isArray(parsed.memory_used_summary) ? parsed.memory_used_summary : [];
  const points = usedIds.map((id, index) => {
    const matched = retrievedMemories.find((memory) => memory.id === id);
    return {
      source: matched ? `${matched.kind || 'unknown'}: ${matched.content}` : id,
      contribution: usedSummaries[index] || '小宇宙未提供该条 memory 的单独说明。',
      memory_id: id,
    };
  });

  return {
    answer_supported: true,
    answer_confidence: usedIds.length >= 2 ? 'high' : usedIds.length === 1 ? 'medium' : 'low',
    memory_contribution_summary: parsed.memory_effect_on_answer || '小宇宙未提供总结合成说明。',
    memory_contribution_points: points,
    without_memory_risk: parsed.without_memory_risk || '未提供无 memory 风险说明。',
  };
}

function mdCase(caseResult) {
  return [
    `### ${caseResult.case_id}`,
    `- 场景：${caseResult.title}`,
    `- customer_id：\`${caseResult.customer_id}\``,
    `- 写入 memory 数：${caseResult.memory_write_count}`,
    `- retrieval mode：${caseResult.retrieval.mode}`,
    `- returned_count：${caseResult.retrieval.returned_count}`,
    `- 命中 memory kinds：${formatKinds(caseResult.returned_memory_kinds)}`,
    `- 命中摘要：${caseResult.returned_memory_preview.join(' | ') || '(none)'}`,
    `- 小宇宙回答对象：${caseResult.reply_audience_label}`,
    `- 无 memory 基线回答：${caseResult.baseline_reply.customer_reply || '(empty)'}`,
    `- 小宇宙真实回答：${caseResult.xiaoyuzhou.customer_reply || '(empty)'}`,
    `- 未使用 memory 数：${caseResult.unused_memory_count}`,
    `- memory 作用总结：${caseResult.memory_impact.memory_contribution_summary}`,
  ].join('\n');
}

function renderTranscript(turns) {
  return turns.map((turn) => `
    <div class="turn ${escapeHtml(turn.speaker)}">
      <div class="turn-role">${escapeHtml(turn.label)}</div>
      <div class="turn-text">${escapeHtml(turn.text)}</div>
    </div>
  `).join('');
}

function renderMemoryRows(rows, emptyText, usedIds = new Set()) {
  if (!rows.length) {
    return `<div class="empty">${escapeHtml(emptyText)}</div>`;
  }
  return rows.map((row, index) => `
    <div class="memory-card ${usedIds.has(row.id) ? 'used' : ''}">
      <div class="memory-head">
        <span class="badge">#${index + 1}</span>
        <span class="badge kind">${escapeHtml(row.kind || 'unknown')}</span>
        <span class="badge">${escapeHtml(row.created_at || '')}</span>
        ${usedIds.has(row.id) ? '<span class="badge used-badge">小宇宙已使用</span>' : ''}
      </div>
      <div class="memory-content">${escapeHtml(row.content)}</div>
      <pre class="memory-meta">${escapeHtml(JSON.stringify(row.metadata || {}, null, 2))}</pre>
    </div>
  `).join('');
}

function renderImpactPoints(points) {
  if (!points.length) {
    return '<li>没有拿到小宇宙可解析的 memory 使用明细。</li>';
  }
  return points.map((point) => `
    <li>
      <div><strong>memory 来源：</strong>${escapeHtml(point.source)}</div>
      <div><strong>起到的作用：</strong>${escapeHtml(point.contribution)}</div>
    </li>
  `).join('');
}

function buildDashboard(summary) {
  const caseCards = summary.cases.map((caseResult) => {
    const usedIds = new Set(caseResult.xiaoyuzhou.memory_used_ids || []);
    return `
    <section class="case-card">
      <div class="case-header">
        <div>
          <h2>${escapeHtml(caseResult.case_id)} · ${escapeHtml(caseResult.title)}</h2>
          <div class="subline">customer: ${escapeHtml(caseResult.customer_name)} · retrieval: ${escapeHtml(caseResult.retrieval.mode)} · returned: ${escapeHtml(String(caseResult.retrieval.returned_count))}</div>
        </div>
        <div class="pill-group">
          <span class="pill">写入 ${escapeHtml(String(caseResult.memory_write_count))} 条 memory</span>
          <span class="pill">DB ${escapeHtml(String(caseResult.db_memory_count))} 条</span>
          <span class="pill ${caseResult.xiaoyuzhou.ok ? 'ok' : 'warn'}">小宇宙真实调用: ${caseResult.xiaoyuzhou.ok ? 'ok' : 'fail'}</span>
        </div>
      </div>

      <div class="grid two">
        <div class="panel">
          <h3>1. 真实原始对话</h3>
          <div class="question"><strong>本轮回复对象：</strong>${escapeHtml(caseResult.reply_audience_label)}<br/><strong>当前目标：</strong>${escapeHtml(caseResult.goal)}</div>
          <div class="chat-thread">${renderTranscript(caseResult.raw_conversation)}</div>
        </div>
        <div class="panel">
          <h3>2. 回答前 / 回答后对比</h3>
          <div class="question"><strong>回答前（无 memory 基线）</strong></div>
          <div class="draft-response">${escapeHtml(caseResult.baseline_reply.customer_reply || caseResult.baseline_reply.error || '(empty)')}</div>
          <div class="question"><strong>回答后（有 memory 真实回答）</strong></div>
          <div class="draft-response">${escapeHtml(caseResult.xiaoyuzhou.customer_reply || caseResult.xiaoyuzhou.error || '(empty)')}</div>
          <div class="impact-summary">
            <div><strong>差异总结：</strong>${escapeHtml(caseResult.reply_delta_summary)}</div>
            <div><strong>memory 作用总结：</strong>${escapeHtml(caseResult.memory_impact.memory_contribution_summary)}</div>
            <div><strong>没有 memory 的风险：</strong>${escapeHtml(caseResult.memory_impact.without_memory_risk)}</div>
            ${caseResult.xiaoyuzhou.next_action ? `<div><strong>下一步：</strong>${escapeHtml(caseResult.xiaoyuzhou.next_action)}</div>` : ''}
          </div>
        </div>
      </div>

      <div class="grid two">
        <div class="panel">
          <h3>3. customer-context 实际取回的 memory</h3>
          <div class="subline">绿色高亮 = 小宇宙实际使用；未高亮 = 取回了但本次没用上。</div>
          ${renderMemoryRows(caseResult.retrieved_memories, '没有取回任何 memory。', usedIds)}
        </div>
        <div class="panel">
          <h3>4. 数据库记录的内容</h3>
          <div class="subline">本 case 共 ${caseResult.unused_memory_count} 条未使用 memory。</div>
          ${renderMemoryRows(caseResult.db_memories, '数据库里没有写入任何 memory。', usedIds)}
        </div>
      </div>

      <div class="panel">
        <h3>5. memory 对这次真实回答起到的作用</h3>
        <ul class="impact-list">${renderImpactPoints(caseResult.memory_impact.memory_contribution_points)}</ul>
        ${caseResult.unused_memories.length ? `<div class="question"><strong>本次未使用的 memory</strong><br/>${escapeHtml(caseResult.unused_memories.map((item) => `${item.kind || 'unknown'}: ${item.content}`).join(' | '))}</div>` : ''}
      </div>

      <details class="panel raw-json">
        <summary>查看小宇宙原始输出 / prompt / case JSON</summary>
        <h4>小宇宙原始可见输出</h4>
        <pre>${escapeHtml(caseResult.xiaoyuzhou.raw_agent_text || '')}</pre>
        <h4>喂给小宇宙的 prompt</h4>
        <pre>${escapeHtml(caseResult.xiaoyuzhou.prompt || '')}</pre>
        <h4>完整 case JSON</h4>
        <pre>${escapeHtml(JSON.stringify(caseResult, null, 2))}</pre>
      </details>
    </section>
  `;
  }).join('');

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Customer Business Case Dashboard</title>
  <style>
    :root {
      --bg: #0b1020;
      --panel: #131a2a;
      --panel-2: #0f1524;
      --text: #e8edf7;
      --muted: #9aa7bd;
      --line: #27324a;
      --accent: #73c0ff;
      --ok: #2fbf71;
      --warn: #ffb020;
    }
    * { box-sizing: border-box; }
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; background: var(--bg); color: var(--text); line-height: 1.5; }
    .page { max-width: 1400px; margin: 0 auto; padding: 24px; }
    h1, h2, h3, h4 { margin: 0 0 12px; }
    .hero, .panel, .case-card { background: var(--panel); border: 1px solid var(--line); border-radius: 16px; }
    .hero { padding: 20px; margin-bottom: 20px; }
    .hero-meta { color: var(--muted); margin-top: 8px; }
    .summary-grid, .grid.two { display: grid; gap: 16px; }
    .summary-grid { grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); margin-top: 16px; }
    .grid.two { grid-template-columns: repeat(auto-fit, minmax(420px, 1fr)); }
    .metric { background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 14px; }
    .metric .label { color: var(--muted); font-size: 13px; }
    .metric .value { font-size: 24px; font-weight: 700; margin-top: 6px; }
    .case-card { padding: 18px; margin-bottom: 18px; }
    .case-header { display: flex; justify-content: space-between; gap: 16px; align-items: flex-start; margin-bottom: 16px; }
    .subline { color: var(--muted); }
    .pill-group, .memory-head { display: flex; gap: 8px; flex-wrap: wrap; }
    .pill, .badge { display: inline-block; padding: 4px 10px; border: 1px solid var(--line); border-radius: 999px; font-size: 12px; color: var(--muted); }
    .pill.ok { color: #bff7d2; border-color: rgba(47,191,113,.45); }
    .pill.warn { color: #ffe0a3; border-color: rgba(255,176,32,.45); }
    .used-badge { color: #bff7d2; border-color: rgba(47,191,113,.45); }
    .panel { padding: 16px; margin-top: 16px; }
    .question, .draft-response, .impact-summary { background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
    .chat-thread { display: flex; flex-direction: column; gap: 10px; }
    .turn { border-radius: 12px; padding: 10px 12px; border: 1px solid transparent; }
    .turn.customer { background: rgba(115,192,255,.12); border-color: rgba(115,192,255,.25); }
    .turn.sales { background: rgba(194,126,255,.12); border-color: rgba(194,126,255,.25); }
    .turn.agent { background: rgba(47,191,113,.12); border-color: rgba(47,191,113,.25); }
    .turn.system { background: rgba(255,176,32,.12); border-color: rgba(255,176,32,.25); }
    .turn.ops { background: rgba(255,118,118,.12); border-color: rgba(255,118,118,.25); }
    .turn-role { font-size: 12px; color: var(--muted); margin-bottom: 4px; }
    .memory-card { background: var(--panel-2); border: 1px solid var(--line); border-radius: 12px; padding: 12px; margin-bottom: 12px; }
    .memory-card.used { border-color: rgba(47,191,113,.45); box-shadow: inset 0 0 0 1px rgba(47,191,113,.18); }
    .memory-content { white-space: pre-wrap; }
    .memory-meta, .raw-json pre { margin: 10px 0 0; white-space: pre-wrap; word-break: break-word; background: #0b1020; border: 1px solid var(--line); border-radius: 10px; padding: 10px; color: #b9c7dc; font-size: 12px; }
    .impact-list { margin: 0; padding-left: 18px; }
    .impact-list li { margin-bottom: 10px; }
    .empty { color: var(--muted); padding: 8px 0; }
    details summary { cursor: pointer; color: var(--accent); }
  </style>
</head>
<body>
  <div class="page">
    <section class="hero">
      <h1>Customer Business Case Dashboard</h1>
      <div class="hero-meta">时间戳：${escapeHtml(summary.timestamp)} · org_id：${escapeHtml(summary.org_id)} · source_tag：${escapeHtml(summary.source_tag)}</div>
      <div class="summary-grid">
        <div class="metric"><div class="label">case 数</div><div class="value">${escapeHtml(String(summary.case_count))}</div></div>
        <div class="metric"><div class="label">memory 写入总数</div><div class="value">${escapeHtml(String(summary.db_assertions.total_inserted_memories))}</div></div>
        <div class="metric"><div class="label">wrong org 读取</div><div class="value">${escapeHtml(String(summary.db_assertions.wrong_org_status))}</div></div>
        <div class="metric"><div class="label">真实小宇宙成功数</div><div class="value">${escapeHtml(String(summary.real_agent_success_count))}/${escapeHtml(String(summary.case_count))}</div></div>
        <div class="metric"><div class="label">平均未使用 memory</div><div class="value">${escapeHtml(String(summary.avg_unused_memory_count))}</div></div>
      </div>
      <div class="hero-meta" style="margin-top: 14px;">${escapeHtml(summary.recommendation.reason)}</div>
    </section>
    ${caseCards}
  </div>
</body>
</html>`;
}

async function main() {
  mkdirSync(outputDir, { recursive: true });

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();

  const beforeAudit = Number((await client.query('select count(*)::int as c from ai_audit_logs')).rows[0].c);
  const orgId = randomUUID();
  const otherOrgId = randomUUID();
  const sourceTag = `business-case-sim-${timestamp}`;

  const cases = [
    {
      case_id: 'case-order-query-001',
      title: '客户查询租赁订单进度',
      customer_name: '王磊-查租赁单',
      profile: { channel: 'wecom', segment: 'rental', city: 'Shanghai' },
      replyAudienceLabel: '客户',
      goal: '给客户明确同步租赁订单最新进度，并尽量能往前推进。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '我想查下租赁订单 RNT-20260511-001，现在到哪一步了？' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '客户询问租赁订单 RNT-20260511-001 现在到哪一步了。',
          metadata: { source: sourceTag, scenario: 'order_query', order_type: 'rental', order_id: 'RNT-20260511-001', actor: 'customer' },
          embedding: makeEmbedding(11),
        },
        {
          kind: 'note',
          content: '系统侧备注：该租赁单已排车，预计今晚送达。',
          metadata: { source: sourceTag, scenario: 'order_query', order_type: 'rental', order_id: 'RNT-20260511-001', actor: 'system' },
          embedding: makeEmbedding(12),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, query_embedding: makeEmbedding(11), match_count: 3 }),
    },
    {
      case_id: 'case-customer-order-001',
      title: '客户提交销售下单需求',
      customer_name: '陈敏-销售下单',
      profile: { channel: 'wecom', segment: 'sales', city: 'Suzhou' },
      replyAudienceLabel: '客户',
      goal: '把销售下单需求接住，并自然推进下一步。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '我想下一个销售单，200 个周转箱，最好月底前到货。' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '客户要下一个销售单，需求是 200 个周转箱，月底前到货。',
          metadata: { source: sourceTag, scenario: 'customer_order', order_type: 'sales', requested_qty: 200, actor: 'customer' },
          embedding: makeEmbedding(21),
        },
        {
          kind: 'summary',
          content: '客户偏好月底交付，对价格敏感，需要先确认含税报价。',
          metadata: { source: sourceTag, scenario: 'customer_order', order_type: 'sales', actor: 'agent' },
          embedding: makeEmbedding(22),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, memory_limit: 5 }),
    },
    {
      case_id: 'case-sales-rental-001',
      title: '销售跟进租赁下单协同',
      customer_name: '赵洁-租赁协同',
      profile: { channel: 'wecom', segment: 'sales-rental', city: 'Ningbo' },
      replyAudienceLabel: '销售同事',
      goal: '给销售一个可执行的租赁协同回复，帮助他补齐执行风险点。',
      rawConversation: [
        { speaker: 'sales', label: '销售', text: '客户新增了一个租赁单，要求周三上午送到现场。' },
        { speaker: 'sales', label: '销售', text: '你这边帮我一起梳理下还要补什么，避免现场出问题。' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '销售反馈客户要新增一个租赁单，现场需要周三上午送到。',
          metadata: { source: sourceTag, scenario: 'sales_rental', order_type: 'rental', actor: 'sales' },
          embedding: makeEmbedding(31),
        },
        {
          kind: 'note',
          content: '执行备注：需要确认收货联系人和现场装卸条件。',
          metadata: { source: sourceTag, scenario: 'sales_rental', order_type: 'rental', actor: 'ops' },
          embedding: makeEmbedding(32),
        },
        {
          kind: 'summary',
          content: '该客户历史上对送达时效要求高，适合优先检索执行类记忆。',
          metadata: { source: sourceTag, scenario: 'sales_rental', order_type: 'rental', actor: 'agent' },
          embedding: makeEmbedding(31),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, query_embedding: makeEmbedding(31), match_count: 3 }),
    },
    {
      case_id: 'case-sales-query-001',
      title: '客户查询销售订单进度',
      customer_name: '孙悦-查销售单',
      profile: { channel: 'wecom', segment: 'sales', city: 'Hangzhou' },
      replyAudienceLabel: '客户',
      goal: '给客户同步销售订单的明确发货进度。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '帮我查下销售订单 SAL-20260512-009，什么时候能发货？' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '客户来问销售订单 SAL-20260512-009 什么时候能发货。',
          metadata: { source: sourceTag, scenario: 'sales_order_query', order_type: 'sales', order_id: 'SAL-20260512-009', actor: 'customer' },
          embedding: makeEmbedding(41),
        },
        {
          kind: 'note',
          content: '系统备注：销售订单已完成备货，预计明天下午出库。',
          metadata: { source: sourceTag, scenario: 'sales_order_query', order_type: 'sales', order_id: 'SAL-20260512-009', actor: 'system' },
          embedding: makeEmbedding(42),
        },
        {
          kind: 'summary',
          content: '该客户查询订单时更关注发货时间，不太关注价格细节。',
          metadata: { source: sourceTag, scenario: 'sales_order_query', order_type: 'sales', actor: 'agent' },
          embedding: makeEmbedding(41),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, query_embedding: makeEmbedding(41), match_count: 3 }),
    },
    {
      case_id: 'case-repeat-order-001',
      title: '同客户连续两次下单后的历史检索',
      customer_name: '李倩-连续下单',
      profile: { channel: 'wecom', segment: 'sales', city: 'Wuxi' },
      replyAudienceLabel: '客户',
      goal: '让小宇宙体现自己记得上午那单，并顺势推进合并发货。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '我下午又补了一单 30 个卡板箱，最好和上午那单一起发。' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '客户上午先下了一单 50 个围板箱，要求本周内到货。',
          metadata: { source: sourceTag, scenario: 'repeat_order', order_type: 'sales', order_stage: 'morning', actor: 'customer' },
          embedding: makeEmbedding(51),
        },
        {
          kind: 'summary',
          content: '首次下单记录：客户偏好先锁库存，再确认对公付款。',
          metadata: { source: sourceTag, scenario: 'repeat_order', order_type: 'sales', order_stage: 'morning', actor: 'agent' },
          embedding: makeEmbedding(52),
        },
        {
          kind: 'conversation',
          content: '客户下午追加第二单 30 个卡板箱，希望和上午订单一起发。',
          metadata: { source: sourceTag, scenario: 'repeat_order', order_type: 'sales', order_stage: 'afternoon', actor: 'customer' },
          embedding: makeEmbedding(53),
        },
        {
          kind: 'note',
          content: '销售备注：两笔订单建议合并发货，减少一次物流安排。',
          metadata: { source: sourceTag, scenario: 'repeat_order', order_type: 'sales', order_stage: 'afternoon', actor: 'sales' },
          embedding: makeEmbedding(54),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, memory_limit: 4 }),
    },
    {
      case_id: 'case-mixed-history-001',
      title: '同一客户 sales/rental 混合历史检索',
      customer_name: '周航-混合业务',
      profile: { channel: 'wecom', segment: 'mixed', city: 'Shanghai' },
      replyAudienceLabel: '客户',
      goal: '识别客户已从 sales 切到 rental，优先围绕当前租赁诉求作答。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '上次买塑料箱那个事情先放一下，我这次想临租 20 个围板箱两周。' },
      ],
      memories: [
        {
          kind: 'conversation',
          content: '客户先咨询销售单，想买 100 个塑料箱用于月末备货。',
          metadata: { source: sourceTag, scenario: 'mixed_history', order_type: 'sales', actor: 'customer' },
          embedding: makeEmbedding(61),
        },
        {
          kind: 'summary',
          content: '销售侧记录：客户对含税报价敏感，但接受分批发货。',
          metadata: { source: sourceTag, scenario: 'mixed_history', order_type: 'sales', actor: 'agent' },
          embedding: makeEmbedding(62),
        },
        {
          kind: 'conversation',
          content: '同一客户随后又发来租赁需求，要 20 个围板箱临租两周。',
          metadata: { source: sourceTag, scenario: 'mixed_history', order_type: 'rental', actor: 'customer' },
          embedding: makeEmbedding(63),
        },
        {
          kind: 'note',
          content: '租赁侧备注：客户要求下周一上午送达，并提前确认联系人。',
          metadata: { source: sourceTag, scenario: 'mixed_history', order_type: 'rental', actor: 'ops' },
          embedding: makeEmbedding(63),
        },
      ],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, query_embedding: makeEmbedding(63), match_count: 4 }),
    },
    {
      case_id: 'case-empty-memory-001',
      title: '空 memory customer 的返回',
      customer_name: '钱程-空记忆客户',
      profile: { channel: 'wecom', segment: 'prospect', city: 'Nanjing' },
      replyAudienceLabel: '客户',
      goal: '验证没有历史 memory 时，小宇宙会给出怎样的基线回复。',
      rawConversation: [
        { speaker: 'customer', label: '客户', text: '你好，我第一次来咨询，你们这边可以做租赁吗？' },
      ],
      memories: [],
      contextBody: (customerId) => ({ org_id: orgId, customer_id: customerId, memory_limit: 3 }),
    },
  ];

  const results = [];

  for (const item of cases) {
    const customer = await createCustomer(orgId, item.customer_name, item.profile);
    const inserted = [];
    for (const memory of item.memories) {
      inserted.push(await appendMemory(orgId, customer.id, memory));
    }
    const context = await getAgentContext(item.contextBody(customer.id));

    const dbRows = await client.query(
      `select id, kind, content, metadata, created_at
       from customer_memories
       where org_id = $1 and customer_id = $2
       order by created_at desc`,
      [orgId, customer.id]
    );

    const insertedMemories = inserted.map((memory) => ({
      id: memory.id,
      kind: memory.kind,
      content: memory.content,
      metadata: memory.metadata,
      created_at: memory.created_at,
    }));

    const retrievedMemories = (context.memories || []).map((row) => ({
      id: row.id,
      kind: inferRetrievedKind(row, insertedMemories),
      content: row.content,
      metadata: row.metadata || {},
      similarity: row.similarity,
      created_at: row.created_at,
    }));

    const baselineRaw = runXiaoyuzhou(item, customer, context, { includeMemories: false });
    const xiaoyuzhouRaw = runXiaoyuzhou(item, customer, context, { includeMemories: true });
    const memoryImpact = deriveMemoryImpact(xiaoyuzhouRaw, retrievedMemories);
    const parsed = xiaoyuzhouRaw.parsed || {};
    const baselineParsed = baselineRaw.parsed || {};
    const usedIdSet = new Set(Array.isArray(parsed.memory_used_ids) ? parsed.memory_used_ids : []);
    const unusedMemories = retrievedMemories.filter((row) => !usedIdSet.has(row.id));
    const replyDeltaSummary = xiaoyuzhouRaw.ok && baselineRaw.ok
      ? `无 memory 时回答更偏基线接待；有 memory 后回答更具体，且新增了：${(Array.isArray(parsed.memory_used_summary) ? parsed.memory_used_summary : []).join('；') || '历史上下文驱动的信息补全。'}`
      : '本次未能完整拿到前后两版可比较回答。';

    results.push({
      case_id: item.case_id,
      title: item.title,
      customer_id: customer.id,
      customer_name: customer.name,
      profile: customer.profile,
      reply_audience_label: item.replyAudienceLabel,
      goal: item.goal,
      raw_conversation: item.rawConversation,
      memory_write_count: inserted.length,
      db_memory_count: dbRows.rows.length,
      db_memory_kinds: dbRows.rows.map((row) => row.kind),
      db_memory_scenarios: dbRows.rows.map((row) => row.metadata.scenario),
      db_memories: dbRows.rows.map((row) => ({
        id: row.id,
        kind: row.kind,
        content: row.content,
        metadata: row.metadata,
        created_at: row.created_at,
      })),
      retrieval: context.retrieval,
      retrieved_memories: retrievedMemories,
      returned_memory_kinds: retrievedMemories.map((row) => row.kind),
      returned_memory_preview: retrievedMemories.map((row) => row.content.slice(0, 60)),
      baseline_reply: {
        ok: baselineRaw.ok,
        error: baselineRaw.error,
        customer_reply: baselineParsed.customer_reply || '',
        memory_used_ids: Array.isArray(baselineParsed.memory_used_ids) ? baselineParsed.memory_used_ids : [],
        memory_used_summary: Array.isArray(baselineParsed.memory_used_summary) ? baselineParsed.memory_used_summary : [],
        memory_effect_on_answer: baselineParsed.memory_effect_on_answer || '',
        without_memory_risk: baselineParsed.without_memory_risk || '',
        next_action: baselineParsed.next_action || '',
        raw_agent_text: baselineRaw.raw_agent_text || '',
        raw_outer_text: baselineRaw.raw_outer_text || '',
        prompt: baselineRaw.prompt || '',
      },
      xiaoyuzhou: {
        ok: xiaoyuzhouRaw.ok,
        error: xiaoyuzhouRaw.error,
        customer_reply: parsed.customer_reply || '',
        memory_used_ids: Array.isArray(parsed.memory_used_ids) ? parsed.memory_used_ids : [],
        memory_used_summary: Array.isArray(parsed.memory_used_summary) ? parsed.memory_used_summary : [],
        memory_effect_on_answer: parsed.memory_effect_on_answer || '',
        without_memory_risk: parsed.without_memory_risk || '',
        next_action: parsed.next_action || '',
        raw_agent_text: xiaoyuzhouRaw.raw_agent_text || '',
        raw_outer_text: xiaoyuzhouRaw.raw_outer_text || '',
        prompt: xiaoyuzhouRaw.prompt || '',
      },
      unused_memories: unusedMemories,
      unused_memory_count: unusedMemories.length,
      reply_delta_summary: replyDeltaSummary,
      memory_impact: memoryImpact,
    });
  }

  const wrongOrgCheck = await request('POST', '/agent/customer-context', {
    org_id: otherOrgId,
    customer_id: results[0].customer_id,
    memory_limit: 3,
  });

  const sourceRows = await client.query(
    `select c.name as customer_name, cm.kind, cm.content, cm.metadata->>'scenario' as scenario
     from customer_memories cm
     join customers c on c.id = cm.customer_id and c.org_id = cm.org_id
     where cm.org_id = $1 and cm.metadata->>'source' = $2
     order by c.name, cm.created_at`,
    [orgId, sourceTag]
  );

  const afterAudit = Number((await client.query('select count(*)::int as c from ai_audit_logs')).rows[0].c);
  const realAgentSuccessCount = results.filter((item) => item.xiaoyuzhou.ok).length;
  const avgUnusedMemoryCount = results.length
    ? Number((results.reduce((sum, item) => sum + item.unused_memory_count, 0) / results.length).toFixed(2))
    : 0;

  const summary = {
    timestamp,
    source_tag: sourceTag,
    org_id: orgId,
    case_count: results.length,
    real_agent_success_count: realAgentSuccessCount,
    avg_unused_memory_count: avgUnusedMemoryCount,
    cases: results,
    db_assertions: {
      total_inserted_memories: sourceRows.rows.length,
      wrong_org_status: wrongOrgCheck.status,
      wrong_org_error: wrongOrgCheck.payload.error,
      ai_audit_logs_delta: afterAudit - beforeAudit,
    },
    recommendation: {
      dashboard_needed_now: true,
      reason: `当前这版已经是“真实原始对话 → customer-context → 小宇宙真实回答 → dashboard复盘”的闭环，适合继续扩 case 并长期保留 dashboard。`,
    },
  };

  const md = [
    '# Business Case Simulation Report',
    '',
    `- 时间戳：${timestamp}`,
    `- org_id：\`${orgId}\``,
    `- source_tag：\`${sourceTag}\``,
    `- case 数：${results.length}`,
    `- 小宇宙真实调用成功数：${realAgentSuccessCount}/${results.length}`,
    `- 平均未使用 memory 数：${avgUnusedMemoryCount}`,
    `- 写入 memory 总数：${summary.db_assertions.total_inserted_memories}`,
    `- wrong org 读取结果：${summary.db_assertions.wrong_org_status} ${summary.db_assertions.wrong_org_error?.code || ''}`,
    `- ai_audit_logs delta：${summary.db_assertions.ai_audit_logs_delta}`,
    '',
    '## Case Results',
    '',
    ...results.map(mdCase),
    '',
    '## Dashboard Recommendation',
    '',
    `- 是否现在需要 dashboard：${summary.recommendation.dashboard_needed_now ? 'yes' : 'no'}`,
    `- 原因：${summary.recommendation.reason}`,
    '',
    '## Notes',
    '',
    '- 这版已接成：真实原始对话 → 调 customer-context → 调小宇宙真实回答 → dashboard 展示真实回答和 memory 作用。',
    '- 新增：回答前（无 memory 基线） vs 回答后（有 memory 真实回答）对比。',
    '- 新增：未使用 memory 高亮与统计，便于看 retrieval 命中了什么但本轮没被用上。',
    '- dashboard 中会额外展示：喂给小宇宙的 prompt、小宇宙原始 JSON 输出、以及被小宇宙标记为实际使用的 memory。',
    '- 当前仍是业务模拟 case，不是线上真实 ERP 闭环；数据库层仍是 Customer Context DB。',
    '- README 说明 V1 的 ai_audit_logs 暂不由 API 自动写入，本轮 delta=0 属于预期。',
  ].join('\n');

  const html = buildDashboard(summary);

  writeFileSync(join(outputDir, 'summary.json'), JSON.stringify(summary, null, 2));
  writeFileSync(join(outputDir, 'report.md'), md);
  writeFileSync(join(outputDir, 'index.html'), html);

  console.log(JSON.stringify({ outputDir, summary }, null, 2));
  await client.end();
}

main().catch(async (error) => {
  console.error(error);
  process.exit(1);
});
