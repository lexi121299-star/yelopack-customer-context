const fs = require("node:fs/promises");
const path = require("node:path");
const { invalidArgument } = require("../errors");

const SESSION_FILE_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.jsonl$/i;

function readSingleQueryValue(value, fieldName) {
  if (value === undefined || value === null || value === "") {
    return null;
  }

  if (Array.isArray(value)) {
    throw invalidArgument(`${fieldName} must be provided once`);
  }

  if (typeof value !== "string") {
    throw invalidArgument(`${fieldName} must be a string`);
  }

  const trimmed = value.trim();
  return trimmed === "" ? null : trimmed;
}

function normalizeOptionalText(value, fieldName, maxLength = 300) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return null;
  }

  if (normalized.length > maxLength) {
    throw invalidArgument(`${fieldName} must be ${maxLength} characters or fewer`);
  }

  return normalized;
}

function normalizeDateTime(value, fieldName) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return null;
  }

  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) {
    throw invalidArgument(`${fieldName} must be a valid datetime`);
  }

  return date.toISOString();
}

function normalizeBoolean(value, fieldName) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return null;
  }

  const lowered = normalized.toLowerCase();
  if (["true", "1", "yes", "是"].includes(lowered)) {
    return true;
  }
  if (["false", "0", "no", "否"].includes(lowered)) {
    return false;
  }

  throw invalidArgument(`${fieldName} must be true or false`);
}

function normalizeIntegerQuery(value, fieldName, defaultValue, options) {
  const normalized = readSingleQueryValue(value, fieldName);
  if (!normalized) {
    return defaultValue;
  }

  if (!/^\d+$/.test(normalized)) {
    throw invalidArgument(`${fieldName} must be an integer`);
  }

  const number = Number(normalized);
  if (number < options.min || number > options.max) {
    throw invalidArgument(
      `${fieldName} must be between ${options.min} and ${options.max}`
    );
  }

  return number;
}

function extractTextContent(content) {
  if (typeof content === "string") {
    return content;
  }

  if (!Array.isArray(content)) {
    return "";
  }

  return content
    .filter((item) => item && item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n\n")
    .trim();
}

function extractThinkingNotes(content) {
  if (!Array.isArray(content)) {
    return [];
  }

  const notes = [];
  for (const item of content) {
    if (!item || item.type !== "thinking") {
      continue;
    }

    if (typeof item.thinking === "string" && item.thinking.trim() !== "") {
      notes.push(item.thinking.trim());
    }

    if (typeof item.thinkingSignature !== "string") {
      continue;
    }

    try {
      const signature = JSON.parse(item.thinkingSignature);
      if (Array.isArray(signature.summary)) {
        for (const summary of signature.summary) {
          if (
            summary &&
            typeof summary.text === "string" &&
            summary.text.trim() !== ""
          ) {
            notes.push(summary.text.trim());
          }
        }
      }
    } catch (_error) {
      // Thinking signatures are optional metadata; malformed signatures should
      // not hide the rest of the session row.
    }
  }

  return notes;
}

function stripReplyDirective(text) {
  return String(text || "")
    .replace(/^\s*\[\[\s*reply_to(?:_current|:[^\]]+)\s*\]\]\s*/i, "")
    .trim();
}

function parseFirstJsonBlock(text) {
  const match = String(text || "").match(/```json\s*([\s\S]*?)```/i);
  if (!match) {
    return {};
  }

  try {
    const parsed = JSON.parse(match[1]);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed
      : {};
  } catch (_error) {
    return {};
  }
}

function extractRuntimeMetadata(text) {
  const metadata = parseFirstJsonBlock(text);
  return {
    chat_id:
      metadata.chat_id ||
      metadata.conversation_label ||
      metadata.from ||
      metadata.to ||
      null,
    message_id: metadata.message_id || null,
    customer_id: metadata.customer_id || metadata.customerId || null,
    sender: metadata.sender || metadata.sender_id || null,
    source_timestamp: metadata.timestamp || null,
    raw: metadata,
  };
}

function cleanUserText(text) {
  return String(text || "")
    .replace(
      /^Conversation info \(untrusted metadata\):\s*```json[\s\S]*?```\s*Sender \(untrusted metadata\):\s*```json[\s\S]*?```\s*/i,
      ""
    )
    .trim();
}

function shortenText(value, maxLength) {
  const text = String(value || "").trim();
  if (text.length <= maxLength) {
    return { text, truncated: false };
  }

  return {
    text: `${text.slice(0, maxLength - 1)}…`,
    truncated: true,
  };
}

function uniqueItems(items) {
  return Array.from(new Set(items.filter(Boolean)));
}

function inferCustomerId(userText, assistantText, metadataCustomerId) {
  if (metadataCustomerId) {
    return metadataCustomerId;
  }

  const text = `${userText}\n${assistantText}`;
  const patterns = [
    /customerCompanyId\s*[=:：]\s*([A-Za-z0-9_-]+)/i,
    /customer[_\s-]?id\s*[=:：]\s*([A-Za-z0-9_-]+)/i,
    /客户\s*ID\s*[=:：]?\s*([A-Za-z0-9_-]+)/i,
    /客户id\s*[=:：]?\s*([A-Za-z0-9_-]+)/i,
  ];

  for (const pattern of patterns) {
    const match = text.match(pattern);
    if (match) {
      return match[1];
    }
  }

  return null;
}

function inferHandoff(text) {
  return /转人工|人工客服|人工接管|人工处理|handoff|移交|交给.*处理|同事接手/.test(
    text
  );
}

function inferHandoffReason(text) {
  if (!inferHandoff(text)) {
    return "";
  }

  if (/用户.*(要求|要|想).*人工|转人工|人工客服/.test(text)) {
    return "用户或回复中明确出现转人工/人工客服诉求。";
  }
  if (/无法处理|不能处理|处理不了|需要.*人工|交给.*处理|移交/.test(text)) {
    return "回复表示当前无法自动处理，需要人工接管。";
  }
  return "命中人工接管相关关键词。";
}

function inferScene(userText, assistantText, usedTools) {
  const text = `${userText}\n${assistantText}`.toLowerCase();
  const compact = `${userText}\n${assistantText}`;

  if (inferHandoff(compact)) {
    return "转人工/接管";
  }
  if (/身份证|手机号|电话|邮箱|隐私|脱敏|pii/.test(compact)) {
    return "隐私与脱敏";
  }
  if (/创建客户|新建客户|create customer|create_customer/.test(compact)) {
    return "客户创建";
  }
  if (/查.*(订单|单据|合同)|销售订单|s\s*单|sp\s*单|query-contracts|list-customers/i.test(compact)) {
    return "单据/合同查询";
  }
  if (/库存|费用|对账/.test(compact)) {
    return "库存/费用/对账";
  }
  if (/下单|创建.*单|建.*单/.test(compact)) {
    return "下单判断";
  }
  if (/客户|customer/.test(compact)) {
    return "客户管理";
  }
  if (/审计|audit|日志|dashboard/.test(compact)) {
    return "审计/测试";
  }
  if (/dream diary|日记|heartbeat/.test(text)) {
    return "自动记忆/日记";
  }
  if (usedTools.length > 0) {
    return "工具调用";
  }

  return "其他";
}

function inferSceneId(scene) {
  const labels = {
    "转人工/接管": "handoff",
    "隐私与脱敏": "privacy_redaction",
    "客户创建": "customer_create",
    "单据/合同查询": "business_record_query",
    "库存/费用/对账": "inventory_billing_reconciliation",
    "下单判断": "order_intent",
    "客户管理": "customer_management",
    "审计/测试": "audit_testing",
    "自动记忆/日记": "auto_memory_diary",
    "工具调用": "tool_call",
    "其他": "other",
  };
  return labels[scene] || "other";
}

function inferAction(scene, userText, assistantText) {
  const text = `${userText}\n${assistantText}`;
  if (scene === "转人工/接管") {
    return "handoff";
  }
  if (scene === "隐私与脱敏") {
    return "privacy_redaction";
  }
  if (scene === "客户创建") {
    return "create_customer";
  }
  if (/查.*(订单|单据|合同)|query-contracts|list-customers/i.test(text)) {
    return "query_business_record";
  }
  if (/库存/.test(text)) {
    return "query_inventory";
  }
  if (/下单|创建.*单|建.*单/.test(text)) {
    return "create_order_intent";
  }
  if (/写.*memory|记忆|memory/.test(text)) {
    return "memory_update";
  }

  return "respond";
}

function inferQueryToolCalled(usedTools) {
  const queryToolPattern =
    /(query|search|list|get|lookup|find|retrieve|contract|customer|order|inventory|memory|wecom_mcp|查|搜|取)/i;
  return usedTools.some((tool) => queryToolPattern.test(tool));
}

function inferHasUnverifiedClaim(assistantText, usedTools) {
  if (!assistantText || usedTools.length > 0) {
    return false;
  }

  const claimPattern =
    /我(刚)?(查了|看了|确认)|已经(完成|确认|创建|写入|保存|跑通|检查)|已(完成|确认|创建|写入|保存|跑通|检查)|成功(创建|写入|跑通|保存|查询)|确认当前|根据.*实际|都还在|记得住/;
  const caveatPattern = /我没有查|无法确认|不确定|可能|大概|应该|需要你确认/;

  return claimPattern.test(assistantText) && !caveatPattern.test(assistantText);
}

function inferExposedInternalReasoning(assistantText, assistantThinkingNotes) {
  const assistantLeakPattern =
    /我需要(先)?(考虑|判断|想一想)|我的思路|内部思考|推理过程|I need to|I wonder|I should probably|Let me think|probably ask|not sure/i;
  const thinkingText = assistantThinkingNotes.join("\n");
  const uncertainThinkingPattern =
    /not sure|wonder|guess|probably|seems|maybe|不确定|猜|犹豫|需要考虑|should probably/i;

  return (
    assistantLeakPattern.test(assistantText || "") ||
    uncertainThinkingPattern.test(thinkingText)
  );
}

function inferNeedsFollowup(assistantText) {
  return /还缺|需要你|请(再|提供|告诉|确认)|你要我|你想让我|下一步|如果你|是否|能否|可以直接说|直接告诉|怎么处理|？|\?/.test(
    assistantText || ""
  );
}

function inferNextStepType({
  handoff,
  needsFollowup,
  fabricationRisk,
  queryToolSuccess,
  assistantText,
}) {
  if (handoff) {
    return "handoff";
  }
  if (needsFollowup) {
    return "wait_user_info";
  }
  if (queryToolSuccess === false) {
    return "retry_or_fix_tool";
  }
  if (fabricationRisk) {
    return "verify_with_tool";
  }
  if (/已(完成|确认|创建|写入|保存|查询|查到)|查到|成功/.test(assistantText || "")) {
    return "done";
  }
  return "none";
}

function buildEvidenceSummary({
  usedTools,
  queryToolCalled,
  queryToolSuccess,
  toolErrorSummary,
  fabricationRisk,
}) {
  if (queryToolCalled && queryToolSuccess === true) {
    return `本轮调用查询工具：${usedTools.join("，")}，未发现工具错误。`;
  }
  if (queryToolCalled && queryToolSuccess === false) {
    return `本轮调用查询工具：${usedTools.join("，")}，但工具返回错误：${toolErrorSummary || "未提取到错误摘要"}`;
  }
  if (fabricationRisk) {
    return "未发现查询工具调用，但回复包含确认式表述，证据链不足。";
  }
  if (usedTools.length > 0) {
    return `本轮调用工具：${usedTools.join("，")}。`;
  }
  return "未发现外部查询工具调用。";
}

function buildDecisionBasis({
  scene,
  action,
  handoff,
  needsFollowup,
  fabricationRisk,
  exposedInternalReasoning,
}) {
  const basis = [`场景由关键词规则推断为“${scene}”。`, `动作推断为“${action}”。`];

  if (handoff) {
    basis.push("命中人工接管相关语义。");
  }
  if (needsFollowup) {
    basis.push("回复要求用户补充信息或确认下一步。");
  }
  if (fabricationRisk) {
    basis.push("回复含确认式表述但缺少本轮查询工具证据。");
  }
  if (exposedInternalReasoning) {
    basis.push("检测到内部思考/不确定判断暴露风险。");
  }

  return basis.join(" ");
}

function inferRuleComplianceStatus({
  queryToolSuccess,
  fabricationRisk,
  exposedInternalReasoning,
}) {
  if (fabricationRisk || exposedInternalReasoning) {
    return "needs_review";
  }
  if (queryToolSuccess === false) {
    return "tool_error";
  }
  return "ok";
}

function inferRemark({
  hasUnverifiedClaim,
  needsFollowup,
  handoff,
  toolErrors,
  exposedInternalReasoning,
}) {
  const remarks = [];

  if (toolErrors) {
    remarks.push("工具返回错误或不可用，需要复核。");
  }
  if (hasUnverifiedClaim) {
    remarks.push("回答里有未使用工具支撑的确认式表述，建议核验。");
  }
  if (needsFollowup) {
    remarks.push("本轮在等用户补充信息或确认下一步。");
  }
  if (handoff) {
    remarks.push("本轮触发人工接管相关语义。");
  }

  if (exposedInternalReasoning) {
    remarks.push("思考备注显示有不确定或假设性判断。");
  }

  return uniqueItems(remarks).join(" ");
}

function buildSessionEntry(turn, options) {
  const assistantText = stripReplyDirective(turn.assistantText || "");
  const userText = cleanUserText(turn.userText || "");
  const userTextResult = shortenText(userText, options.maxTextLength);
  const assistantTextResult = shortenText(assistantText, options.maxTextLength);
  const metadata = turn.metadata || {};
  const usedTools = uniqueItems(turn.usedTools || []);
  const combinedText = `${userText}\n${assistantText}`;
  const handoff = inferHandoff(combinedText);
  const handoffReason = inferHandoffReason(combinedText);
  const scene = inferScene(userText, assistantText, usedTools);
  const sceneId = inferSceneId(scene);
  const action = inferAction(scene, userText, assistantText);
  const actionId = action;
  const queryToolCalled = inferQueryToolCalled(usedTools);
  const queryToolSuccess = queryToolCalled ? !turn.toolErrors : null;
  const toolErrorSummary = shortenText(
    uniqueItems(turn.toolErrorSummaries || []).join(" | "),
    300
  ).text;
  const hasUnverifiedClaim = inferHasUnverifiedClaim(assistantText, usedTools);
  const exposedInternalReasoning = inferExposedInternalReasoning(
    assistantText,
    turn.assistantThinkingNotes || []
  );
  const fabricationRisk = hasUnverifiedClaim;
  const needsFollowup = inferNeedsFollowup(assistantText);
  const nextStepType = inferNextStepType({
    handoff,
    needsFollowup,
    fabricationRisk,
    queryToolSuccess,
    assistantText,
  });
  const evidenceSummary = buildEvidenceSummary({
    usedTools,
    queryToolCalled,
    queryToolSuccess,
    toolErrorSummary,
    fabricationRisk,
  });
  const decisionBasis = buildDecisionBasis({
    scene,
    action,
    handoff,
    needsFollowup,
    fabricationRisk,
    exposedInternalReasoning,
  });
  const ruleComplianceStatus = inferRuleComplianceStatus({
    queryToolSuccess,
    fabricationRisk,
    exposedInternalReasoning,
  });
  const remark = inferRemark({
    hasUnverifiedClaim,
    needsFollowup,
    handoff,
    toolErrors: turn.toolErrors,
    exposedInternalReasoning,
  });

  return {
    entry_id: `${turn.sessionId}:${metadata.message_id || turn.userMessageId}`,
    session_id: turn.sessionId,
    chat_id: metadata.chat_id || null,
    customer_id: inferCustomerId(userText, assistantText, metadata.customer_id),
    message_id: metadata.message_id || turn.userMessageId,
    timestamp: turn.timestamp || null,
    user_text: userTextResult.text,
    assistant_text: assistantTextResult.text,
    user_text_truncated: userTextResult.truncated,
    assistant_text_truncated: assistantTextResult.truncated,
    scene,
    scene_id: sceneId,
    action,
    action_id: actionId,
    handoff,
    handoff_reason: handoffReason,
    used_tools: usedTools,
    has_unverified_claim: hasUnverifiedClaim,
    needs_followup: needsFollowup,
    next_step_type: nextStepType,
    query_tool_called: queryToolCalled,
    query_tool_success: queryToolSuccess,
    tool_error_summary: toolErrorSummary,
    evidence_summary: evidenceSummary,
    decision_basis: decisionBasis,
    exposed_internal_reasoning: exposedInternalReasoning,
    fabrication_risk: fabricationRisk,
    rule_compliance_status: ruleComplianceStatus,
    remark,
  };
}

function parseJsonLine(line) {
  if (!line.trim()) {
    return null;
  }
  return JSON.parse(line);
}

async function parseSessionFile(filePath, options) {
  const defaultSessionId = path.basename(filePath, ".jsonl");
  const content = await fs.readFile(filePath, "utf8");
  const lines = content.split(/\r?\n/);
  const entries = [];
  let sessionId = defaultSessionId;
  let currentTurn = null;

  function pushCurrentTurn() {
    if (currentTurn) {
      entries.push(buildSessionEntry(currentTurn, options));
      currentTurn = null;
    }
  }

  for (const line of lines) {
    let record;
    try {
      record = parseJsonLine(line);
    } catch (_error) {
      continue;
    }
    if (!record) {
      continue;
    }

    if (record.type === "session" && record.id) {
      sessionId = record.id;
      continue;
    }

    if (record.type === "custom_message") {
      if (
        currentTurn &&
        record.customType === "openclaw.runtime-context" &&
        typeof record.content === "string"
      ) {
        currentTurn.metadata = {
          ...currentTurn.metadata,
          ...extractRuntimeMetadata(record.content),
        };
      }
      continue;
    }

    if (record.type !== "message" || !record.message) {
      continue;
    }

    const role = record.message.role;
    if (role === "user") {
      pushCurrentTurn();
      const userText = extractTextContent(record.message.content);
      currentTurn = {
        sessionId,
        userMessageId: record.id,
        timestamp: record.timestamp || record.message.timestamp || null,
        userText,
        assistantText: "",
        assistantThinkingNotes: [],
        usedTools: [],
        toolErrors: false,
        toolErrorSummaries: [],
        metadata: extractRuntimeMetadata(userText),
      };
      continue;
    }

    if (!currentTurn) {
      continue;
    }

    if (role === "toolResult") {
      currentTurn.usedTools.push(record.message.toolName);
      const toolText = extractTextContent(record.message.content);
      const hasToolError =
        record.message.isError === true ||
        /"error"\s*:|error|failed|不可用|失败|unauthorized|timeout|exception/i.test(
          toolText
        );
      currentTurn.toolErrors =
        currentTurn.toolErrors || hasToolError;
      if (hasToolError) {
        currentTurn.toolErrorSummaries.push(shortenText(toolText, 240).text);
      }
      continue;
    }

    if (role === "assistant") {
      currentTurn.assistantText = extractTextContent(record.message.content);
      currentTurn.assistantThinkingNotes = extractThinkingNotes(
        record.message.content
      );
      pushCurrentTurn();
    }
  }

  pushCurrentTurn();
  return entries;
}

function compareTimestampDesc(left, right) {
  const leftTime = Date.parse(left.timestamp || "");
  const rightTime = Date.parse(right.timestamp || "");

  if (Number.isNaN(leftTime) && Number.isNaN(rightTime)) {
    return 0;
  }
  if (Number.isNaN(leftTime)) {
    return 1;
  }
  if (Number.isNaN(rightTime)) {
    return -1;
  }
  return rightTime - leftTime;
}

function matchesTextFilter(item, query) {
  if (!query) {
    return true;
  }

  const haystack = [
    item.session_id,
    item.chat_id,
    item.customer_id,
    item.message_id,
    item.user_text,
    item.assistant_text,
    item.scene,
    item.scene_id,
    item.action,
    item.action_id,
    item.handoff_reason,
    item.next_step_type,
    item.tool_error_summary,
    item.evidence_summary,
    item.decision_basis,
    item.rule_compliance_status,
    item.remark,
    item.used_tools.join(" "),
  ]
    .filter(Boolean)
    .join("\n")
    .toLowerCase();

  return haystack.includes(query.toLowerCase());
}

function matchesFilters(item, filters) {
  if (filters.sessionId && item.session_id !== filters.sessionId) {
    return false;
  }
  if (filters.chatId && item.chat_id !== filters.chatId) {
    return false;
  }
  if (filters.customerId && item.customer_id !== filters.customerId) {
    return false;
  }
  if (
    filters.hasUnverifiedClaim !== null &&
    item.has_unverified_claim !== filters.hasUnverifiedClaim
  ) {
    return false;
  }
  if (
    filters.needsFollowup !== null &&
    item.needs_followup !== filters.needsFollowup
  ) {
    return false;
  }
  if (
    filters.fabricationRisk !== null &&
    item.fabrication_risk !== filters.fabricationRisk
  ) {
    return false;
  }
  if (
    filters.exposedInternalReasoning !== null &&
    item.exposed_internal_reasoning !== filters.exposedInternalReasoning
  ) {
    return false;
  }
  if (
    filters.queryToolSuccess !== null &&
    item.query_tool_success !== filters.queryToolSuccess
  ) {
    return false;
  }
  if (
    filters.handoffReason &&
    !String(item.handoff_reason || "").includes(filters.handoffReason)
  ) {
    return false;
  }
  if (filters.from && item.timestamp && new Date(item.timestamp) < new Date(filters.from)) {
    return false;
  }
  if (filters.to && item.timestamp && new Date(item.timestamp) > new Date(filters.to)) {
    return false;
  }

  return matchesTextFilter(item, filters.query);
}

class SessionLogService {
  constructor(options = {}) {
    this.sessionsDir = options.sessionsDir;
    this.defaultLimit = options.defaultLimit || 50;
    this.maxLimit = options.maxLimit || 200;
    this.maxOffset = options.maxOffset || 100_000;
    this.maxTextLength = options.maxTextLength || 4_000;
  }

  normalizeQuery(query) {
    const from = normalizeDateTime(query.from, "from");
    const to = normalizeDateTime(query.to, "to");

    if (from && to && new Date(from) > new Date(to)) {
      throw invalidArgument("from must be earlier than or equal to to");
    }

    return {
      query: normalizeOptionalText(query.q, "q"),
      sessionId: normalizeOptionalText(query.session_id, "session_id"),
      chatId: normalizeOptionalText(query.chat_id, "chat_id"),
      customerId: normalizeOptionalText(query.customer_id, "customer_id"),
      hasUnverifiedClaim: normalizeBoolean(
        query.has_unverified_claim,
        "has_unverified_claim"
      ),
      needsFollowup: normalizeBoolean(query.needs_followup, "needs_followup"),
      fabricationRisk: normalizeBoolean(
        query.fabrication_risk,
        "fabrication_risk"
      ),
      exposedInternalReasoning: normalizeBoolean(
        query.exposed_internal_reasoning,
        "exposed_internal_reasoning"
      ),
      queryToolSuccess: normalizeBoolean(
        query.query_tool_success,
        "query_tool_success"
      ),
      handoffReason: normalizeOptionalText(query.handoff_reason, "handoff_reason"),
      from,
      to,
      limit: normalizeIntegerQuery(query.limit, "limit", this.defaultLimit, {
        min: 1,
        max: this.maxLimit,
      }),
      offset: normalizeIntegerQuery(query.offset, "offset", 0, {
        min: 0,
        max: this.maxOffset,
      }),
    };
  }

  async listSessionLogs(query = {}) {
    const filters = this.normalizeQuery(query);
    let files;

    try {
      const dirents = await fs.readdir(this.sessionsDir, { withFileTypes: true });
      files = dirents
        .filter((dirent) => dirent.isFile() && SESSION_FILE_PATTERN.test(dirent.name))
        .map((dirent) => path.join(this.sessionsDir, dirent.name));
    } catch (error) {
      if (error.code === "ENOENT") {
        files = [];
      } else {
        throw error;
      }
    }

    const parsedFiles = await Promise.all(
      files.map(async (file) => {
        try {
          return await parseSessionFile(file, {
            maxTextLength: this.maxTextLength,
          });
        } catch (_error) {
          return [];
        }
      })
    );

    const allItems = parsedFiles
      .flat()
      .filter((item) => matchesFilters(item, filters))
      .sort(compareTimestampDesc);
    const items = allItems.slice(filters.offset, filters.offset + filters.limit);

    return {
      items,
      total: allItems.length,
      limit: filters.limit,
      offset: filters.offset,
      source_dir: this.sessionsDir,
      source_file_count: files.length,
    };
  }
}

module.exports = {
  SessionLogService,
  buildSessionEntry,
  extractRuntimeMetadata,
  parseSessionFile,
};
