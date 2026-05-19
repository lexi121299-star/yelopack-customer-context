const test = require("node:test");
const assert = require("node:assert/strict");
const { randomUUID } = require("node:crypto");
const { SessionReviewService } = require("../src/services/sessionReviewService");

function createFakeReviewPool() {
  const reviews = [];

  return {
    reviews,
    async query(sql, params = []) {
      const normalizedSql = sql.replace(/\s+/g, " ").trim();

      if (normalizedSql.startsWith("create extension")) {
        return { rows: [] };
      }

      if (
        normalizedSql.includes("from ai_session_reviews") &&
        normalizedSql.includes("where session_id = $1")
      ) {
        const [sessionId, messageId] = params;
        const review = reviews.find(
          (item) => item.session_id === sessionId && item.message_id === messageId
        );
        return { rows: review ? [review] : [] };
      }

      if (normalizedSql.includes("join unnest($1::text[], $2::text[])")) {
        const [sessionIds, messageIds] = params;
        const wanted = new Set(
          sessionIds.map((sessionId, index) => `${sessionId}:${messageIds[index]}`)
        );
        return {
          rows: reviews.filter((item) =>
            wanted.has(`${item.session_id}:${item.message_id}`)
          ),
        };
      }

      if (normalizedSql.includes("insert into ai_session_reviews")) {
        const [
          sessionId,
          messageId,
          chatId,
          customerId,
          timestamp,
          sceneId,
          actionId,
          handoff,
          handoffReason,
          queryToolCalled,
          queryToolSuccess,
          usedToolsJson,
          fabricationRisk,
          exposedInternalReasoning,
          ruleComplianceStatus,
          reviewStatus,
          reviewer,
          reviewNote,
          issueType,
          ruleRefsJson,
          workflowRef,
        ] = params;
        const existingIndex = reviews.findIndex(
          (item) => item.session_id === sessionId && item.message_id === messageId
        );
        const row = {
          id:
            existingIndex >= 0
              ? reviews[existingIndex].id
              : randomUUID(),
          session_id: sessionId,
          message_id: messageId,
          chat_id: chatId,
          customer_id: customerId,
          timestamp,
          scene_id: sceneId,
          action_id: actionId,
          handoff,
          handoff_reason: handoffReason,
          query_tool_called: queryToolCalled,
          query_tool_success: queryToolSuccess,
          used_tools: JSON.parse(usedToolsJson),
          fabrication_risk: fabricationRisk,
          exposed_internal_reasoning: exposedInternalReasoning,
          rule_compliance_status: ruleComplianceStatus,
          review_status: reviewStatus,
          reviewer,
          review_note: reviewNote,
          issue_type: issueType,
          rule_refs: JSON.parse(ruleRefsJson),
          workflow_ref: workflowRef,
          created_at:
            existingIndex >= 0
              ? reviews[existingIndex].created_at
              : "2026-05-19T00:00:00.000Z",
          updated_at: "2026-05-19T00:01:00.000Z",
        };

        if (existingIndex >= 0) {
          reviews[existingIndex] = row;
        } else {
          reviews.push(row);
        }
        return { rows: [row] };
      }

      throw new Error(`Unhandled SQL in fake pool: ${normalizedSql}`);
    },
  };
}

test("SessionReviewService upserts a selected session log review", async () => {
  const pool = createFakeReviewPool();
  const service = new SessionReviewService(pool);

  const result = await service.upsertReview({
    session_id: "session-1",
    message_id: "message-1",
    chat_id: "wecom:alice",
    customer_id: "7995",
    timestamp: "2026-05-19T08:00:00.000Z",
    scene_id: "business_record_query",
    action_id: "query_business_record",
    handoff: false,
    handoff_reason: "",
    query_tool_called: true,
    query_tool_success: false,
    used_tools: ["query_contracts", "query_contracts"],
    fabrication_risk: false,
    exposed_internal_reasoning: false,
    rule_compliance_status: "tool_error",
    review_status: "confirmed_issue",
    reviewer: "小宇宙复盘",
    review_note: "工具失败后不能给确认结论。",
    issue_type: "tool_error",
    rule_refs: ["no-fabrication", "tool-required", "tool-required"],
    workflow_ref: "contract-query-v1",
  });

  assert.equal(result.review.review_status, "confirmed_issue");
  assert.equal(result.review.issue_type, "tool_error");
  assert.deepEqual(result.review.used_tools, ["query_contracts"]);
  assert.deepEqual(result.review.rule_refs, ["no-fabrication", "tool-required"]);

  const loaded = await service.getReview({
    session_id: "session-1",
    message_id: "message-1",
  });
  assert.equal(loaded.review.review_note, "工具失败后不能给确认结论。");
});

test("SessionReviewService attaches review summaries to session log rows", async () => {
  const pool = createFakeReviewPool();
  const service = new SessionReviewService(pool);

  await service.upsertReview({
    session_id: "session-2",
    message_id: "message-2",
    review_status: "false_positive",
    reviewer: "Alice",
    issue_type: "fabrication_risk",
    review_note: "这条不是问题。",
  });

  const items = await service.attachReviewSummaries([
    { session_id: "session-2", message_id: "message-2" },
    { session_id: "session-3", message_id: "message-3" },
  ]);

  assert.equal(items[0].review_status, "false_positive");
  assert.equal(items[0].reviewer, "Alice");
  assert.equal(items[1].review_status, "unreviewed");
  assert.equal(items[1].review_note, "");
});

test("SessionReviewService rejects invalid review status", async () => {
  const service = new SessionReviewService(createFakeReviewPool());

  await assert.rejects(
    () =>
      service.upsertReview({
        session_id: "session-4",
        message_id: "message-4",
        review_status: "done",
      }),
    { code: "INVALID_ARGUMENT" }
  );
});
