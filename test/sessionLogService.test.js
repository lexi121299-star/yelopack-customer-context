const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { SessionLogService } = require("../src/services/sessionLogService");

async function makeTempSessionsDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), "session-log-service-"));
}

async function writeJsonl(filePath, records) {
  await fs.writeFile(
    filePath,
    records.map((record) => JSON.stringify(record)).join("\n"),
    "utf8"
  );
}

test("listSessionLogs extracts OpenClaw runtime fields and inferred audit markers", async () => {
  const sessionsDir = await makeTempSessionsDir();
  const sessionId = "11111111-1111-4111-8111-111111111111";
  await writeJsonl(path.join(sessionsDir, `${sessionId}.jsonl`), [
    {
      type: "session",
      id: sessionId,
      timestamp: "2026-05-14T01:17:10.523Z",
    },
    {
      type: "message",
      id: "user-1",
      timestamp: "2026-05-14T01:17:10.586Z",
      message: {
        role: "user",
        content: [
          {
            type: "text",
            text: "帮我创建客户，手机号 [[PII_PHONE_1]]，邮箱 [[PII_EMAIL_1]]。",
          },
        ],
      },
    },
    {
      type: "custom_message",
      customType: "openclaw.runtime-context",
      content:
        'Conversation info (untrusted metadata):\n```json\n{"chat_id":"wecom:alice","message_id":"external-1","sender":"Alice","timestamp":"Thu 2026-05-14 09:17 GMT+8"}\n```',
    },
    {
      type: "message",
      id: "assistant-1",
      timestamp: "2026-05-14T01:17:17.826Z",
      message: {
        role: "assistant",
        content: [
          {
            type: "thinking",
            thinking:
              "I wonder if there is enough information, so I should probably ask for missing fields.",
          },
          {
            type: "text",
            text: "[[reply_to_current]] 目前还缺客户姓名/公司名称，请告诉我下一步怎么处理？",
          },
        ],
      },
    },
  ]);

  await writeJsonl(path.join(sessionsDir, "22222222-2222-4222-8222-222222222222.jsonl"), [
    {
      type: "session",
      id: "22222222-2222-4222-8222-222222222222",
      timestamp: "2026-05-14T02:00:00.000Z",
    },
    {
      type: "message",
      id: "user-2",
      timestamp: "2026-05-14T02:00:00.000Z",
      message: {
        role: "user",
        content: [{ type: "text", text: "帮我查合同 customerCompanyId=7995" }],
      },
    },
    {
      type: "message",
      id: "tool-1",
      message: {
        role: "toolResult",
        toolName: "query_contracts",
        content: [{ type: "text", text: '{"ok":true}' }],
      },
    },
    {
      type: "message",
      id: "assistant-2",
      timestamp: "2026-05-14T02:00:05.000Z",
      message: {
        role: "assistant",
        content: [{ type: "text", text: "已查到合同编号 DSF455435。" }],
      },
    },
  ]);

  const service = new SessionLogService({
    sessionsDir,
    defaultLimit: 10,
    maxTextLength: 500,
  });
  const result = await service.listSessionLogs({});

  assert.equal(result.total, 2);
  assert.equal(result.source_file_count, 2);

  const createCustomer = result.items.find((item) => item.message_id === "external-1");
  assert.equal(createCustomer.session_id, sessionId);
  assert.equal(createCustomer.chat_id, "wecom:alice");
  assert.equal(createCustomer.scene, "隐私与脱敏");
  assert.equal(createCustomer.scene_id, "privacy_redaction");
  assert.equal(createCustomer.action, "privacy_redaction");
  assert.equal(createCustomer.action_id, "privacy_redaction");
  assert.equal(createCustomer.query_tool_called, false);
  assert.equal(createCustomer.query_tool_success, null);
  assert.equal(createCustomer.exposed_internal_reasoning, true);
  assert.equal(createCustomer.fabrication_risk, false);
  assert.equal(createCustomer.needs_followup, true);
  assert.equal(createCustomer.next_step_type, "wait_user_info");
  assert.equal(createCustomer.has_unverified_claim, false);
  assert.equal(createCustomer.rule_compliance_status, "needs_review");
  assert.match(createCustomer.evidence_summary, /未发现外部查询工具调用/);
  assert.match(createCustomer.decision_basis, /隐私与脱敏/);
  assert.match(createCustomer.remark, /补充信息/);
  assert.match(createCustomer.remark, /不确定/);

  const queryContract = result.items.find((item) => item.customer_id === "7995");
  assert.equal(queryContract.scene, "单据/合同查询");
  assert.equal(queryContract.scene_id, "business_record_query");
  assert.deepEqual(queryContract.used_tools, ["query_contracts"]);
  assert.equal(queryContract.query_tool_called, true);
  assert.equal(queryContract.query_tool_success, true);
  assert.equal(queryContract.has_unverified_claim, false);
  assert.equal(queryContract.next_step_type, "done");
  assert.equal(queryContract.rule_compliance_status, "ok");
  assert.match(queryContract.evidence_summary, /query_contracts/);
});

test("listSessionLogs filters by risk markers", async () => {
  const sessionsDir = await makeTempSessionsDir();
  await writeJsonl(
    path.join(sessionsDir, "33333333-3333-4333-8333-333333333333.jsonl"),
    [
      {
        type: "session",
        id: "33333333-3333-4333-8333-333333333333",
      },
      {
        type: "message",
        id: "user-3",
        timestamp: "2026-05-14T03:00:00.000Z",
        message: {
          role: "user",
          content: [{ type: "text", text: "你之前的进度还在吗？" }],
        },
      },
      {
        type: "message",
        id: "assistant-3",
        timestamp: "2026-05-14T03:00:05.000Z",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "我刚查了长期记忆，你之前的进度都还在。" }],
        },
      },
    ]
  );

  const service = new SessionLogService({ sessionsDir });
  const result = await service.listSessionLogs({
    fabrication_risk: "true",
  });

  assert.equal(result.total, 1);
  assert.equal(result.items[0].has_unverified_claim, true);
  assert.equal(result.items[0].fabrication_risk, true);
  assert.equal(result.items[0].next_step_type, "verify_with_tool");
  assert.equal(result.items[0].rule_compliance_status, "needs_review");
  assert.match(result.items[0].remark, /建议核验/);
});

test("listSessionLogs marks failed query tools", async () => {
  const sessionsDir = await makeTempSessionsDir();
  await writeJsonl(
    path.join(sessionsDir, "44444444-4444-4444-8444-444444444444.jsonl"),
    [
      {
        type: "session",
        id: "44444444-4444-4444-8444-444444444444",
      },
      {
        type: "message",
        id: "user-4",
        timestamp: "2026-05-14T04:00:00.000Z",
        message: {
          role: "user",
          content: [{ type: "text", text: "帮我查合同 customerCompanyId=8888" }],
        },
      },
      {
        type: "message",
        id: "tool-4",
        message: {
          role: "toolResult",
          toolName: "query_contracts",
          isError: true,
          content: [{ type: "text", text: '{"error":"upstream failed"}' }],
        },
      },
      {
        type: "message",
        id: "assistant-4",
        timestamp: "2026-05-14T04:00:05.000Z",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "工具查询失败，我会先修复后再确认。" }],
        },
      },
    ]
  );

  const service = new SessionLogService({ sessionsDir });
  const result = await service.listSessionLogs({
    query_tool_success: "false",
  });

  assert.equal(result.total, 1);
  assert.equal(result.items[0].query_tool_called, true);
  assert.equal(result.items[0].query_tool_success, false);
  assert.equal(result.items[0].next_step_type, "retry_or_fix_tool");
  assert.equal(result.items[0].rule_compliance_status, "tool_error");
  assert.match(result.items[0].tool_error_summary, /upstream failed/);
});

test("listSessionLogs extracts handoff reason", async () => {
  const sessionsDir = await makeTempSessionsDir();
  await writeJsonl(
    path.join(sessionsDir, "55555555-5555-4555-8555-555555555555.jsonl"),
    [
      {
        type: "session",
        id: "55555555-5555-4555-8555-555555555555",
      },
      {
        type: "message",
        id: "user-5",
        timestamp: "2026-05-14T05:00:00.000Z",
        message: {
          role: "user",
          content: [{ type: "text", text: "这个订单太复杂了，帮我转人工。" }],
        },
      },
      {
        type: "message",
        id: "assistant-5",
        timestamp: "2026-05-14T05:00:05.000Z",
        message: {
          role: "assistant",
          content: [{ type: "text", text: "好的，我帮你转人工客服继续处理。" }],
        },
      },
    ]
  );

  const service = new SessionLogService({ sessionsDir });
  const result = await service.listSessionLogs({
    handoff_reason: "人工",
  });

  assert.equal(result.total, 1);
  assert.equal(result.items[0].handoff, true);
  assert.match(result.items[0].handoff_reason, /人工/);
  assert.equal(result.items[0].next_step_type, "handoff");
});
