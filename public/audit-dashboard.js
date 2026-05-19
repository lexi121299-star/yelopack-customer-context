const state = {
  activeTab: "audit",
  items: [],
  total: 0,
  limit: 25,
  offset: 0,
  selectedId: null,
};

const sessionLogState = {
  items: [],
  total: 0,
  limit: 25,
  offset: 0,
  selectedEntryId: null,
};

const DISPLAY_VERSION = "yelopack_v1";

const elements = {
  tabButtons: document.querySelectorAll(".tab-button"),
  auditView: document.querySelector("#auditView"),
  sessionLogsView: document.querySelector("#sessionLogsView"),
  form: document.querySelector("#filterForm"),
  rows: document.querySelector("#auditRows"),
  listState: document.querySelector("#listState"),
  resultSummary: document.querySelector("#resultSummary"),
  pageState: document.querySelector("#pageState"),
  prevButton: document.querySelector("#prevButton"),
  nextButton: document.querySelector("#nextButton"),
  refreshButton: document.querySelector("#refreshButton"),
  resetButton: document.querySelector("#resetButton"),
  detailPanel: document.querySelector("#detailPanel"),
  connectionState: document.querySelector("#connectionState"),
  sessionLogForm: document.querySelector("#sessionLogFilterForm"),
  sessionLogRows: document.querySelector("#sessionLogRows"),
  sessionLogListState: document.querySelector("#sessionLogListState"),
  sessionResultSummary: document.querySelector("#sessionResultSummary"),
  sessionPageState: document.querySelector("#sessionPageState"),
  sessionPrevButton: document.querySelector("#sessionPrevButton"),
  sessionNextButton: document.querySelector("#sessionNextButton"),
  sessionResetButton: document.querySelector("#sessionResetButton"),
  sessionLogDetailPanel: document.querySelector("#sessionLogDetailPanel"),
};

function getAuditIdFromPath() {
  const match = window.location.pathname.match(/^\/audit\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
}

function getActiveTabFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return params.get("tab") === "session-logs" ? "session-logs" : "audit";
}

function parsePositiveInteger(value, fallback) {
  if (!value || !/^\d+$/.test(value)) {
    return fallback;
  }
  return Number(value);
}

function setConnection(text, isError = false) {
  elements.connectionState.textContent = text;
  elements.connectionState.classList.toggle("is-error", isError);
}

function formatStatus(status) {
  const labels = {
    success: "成功",
    blocked: "已拦截",
    error: "错误",
  };
  return labels[status] || status || "-";
}

function formatAction(action) {
  const labels = {
    create_customer: "创建客户",
    append_customer_memory: "追加记忆",
    get_agent_customer_context: "读取客户上下文",
  };
  return labels[action] || action || "-";
}

async function fetchJson(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      accept: "application/json",
      ...(options.headers || {}),
    },
  });
  const payload = await response.json();

  if (!response.ok) {
    const message = payload.error
      ? `${payload.error.code}: ${payload.error.message}`
      : `HTTP ${response.status}`;
    throw new Error(message);
  }

  return payload;
}

function formatDate(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

function formatFullDate(value) {
  if (!value) {
    return "-";
  }

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) {
    return value;
  }

  return new Intl.DateTimeFormat("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  }).format(date);
}

function shortText(value, length = 12) {
  if (!value) {
    return "-";
  }

  const text = String(value);
  if (text.length <= length) {
    return text;
  }

  return `${text.slice(0, Math.max(4, length - 4))}...${text.slice(-4)}`;
}

function getCustomerField(item, fieldName) {
  if (!item.customer) {
    return null;
  }

  return item.customer[fieldName] || null;
}

function getDisplayVersion() {
  return DISPLAY_VERSION;
}

function makeElement(tagName, className, text) {
  const element = document.createElement(tagName);
  if (className) {
    element.className = className;
  }
  if (text !== undefined) {
    element.textContent = text;
  }
  return element;
}

function makeStatusBadge(status) {
  const badge = makeElement(
    "span",
    `status-badge status-${status}`,
    formatStatus(status)
  );
  return badge;
}

function makeBooleanBadge(value) {
  const badge = makeElement(
    "span",
    `boolean-badge${value ? " is-true" : ""}`,
    value ? "是" : "否"
  );
  return badge;
}

function makeNullableBooleanBadge(value) {
  if (value === null || value === undefined) {
    return "-";
  }
  return makeBooleanBadge(value);
}

function makeQuerySuccessBadge(value) {
  if (value === null || value === undefined) {
    return "-";
  }

  const badge = makeElement(
    "span",
    `boolean-badge${value ? " is-good" : " is-true"}`,
    value ? "成功" : "失败"
  );
  return badge;
}

function makeToolList(tools) {
  if (!tools || tools.length === 0) {
    return "-";
  }

  return tools.join("，");
}

function formatRuleStatus(status) {
  const labels = {
    ok: "通过",
    needs_review: "需复核",
    tool_error: "工具错误",
  };
  return labels[status] || status || "-";
}

function formatNextStepType(type) {
  const labels = {
    handoff: "转人工",
    wait_user_info: "等用户补信息",
    retry_or_fix_tool: "重试/修工具",
    verify_with_tool: "先查证",
    done: "已完成",
    none: "无",
  };
  return labels[type] || type || "-";
}

function formatReviewStatus(status) {
  const labels = {
    unreviewed: "未复核",
    false_positive: "误报",
    confirmed_issue: "确认问题",
    needs_followup: "需跟进",
  };
  return labels[status] || status || "未复核";
}

function makeReviewBadge(status) {
  const normalized = status || "unreviewed";
  return makeElement(
    "span",
    `review-badge review-${normalized}`,
    formatReviewStatus(normalized)
  );
}

function formatIssueType(type) {
  const labels = {
    fabrication_risk: "编造风险",
    exposed_internal_reasoning: "内部思考",
    tool_error: "工具错误",
    handoff_issue: "转人工问题",
    rule_violation: "规则违背",
    other: "其他",
  };
  return labels[type] || type || "-";
}

function appendCell(row, content, className) {
  const cell = makeElement("td", className);
  if (content instanceof Node) {
    cell.append(content);
  } else {
    cell.textContent = content === undefined || content === null ? "-" : content;
  }
  row.append(cell);
  return cell;
}

function buildQueryParams() {
  const params = new URLSearchParams();
  const formData = new FormData(elements.form);

  for (const [key, value] of formData.entries()) {
    const normalized = String(value).trim();
    if (normalized) {
      params.set(key, normalized);
    }
  }

  params.set("limit", String(state.limit));
  params.set("offset", String(state.offset));
  return params;
}

function updateUrl(pathname) {
  const params = buildQueryParams();
  const query = params.toString();
  window.history.pushState({}, "", `${pathname}${query ? `?${query}` : ""}`);
}

function fillFormFromUrl() {
  const params = new URLSearchParams(window.location.search);
  for (const element of elements.form.elements) {
    if (!element.name) {
      continue;
    }

    const value = params.get(element.name) || "";
    element.value = value.slice(0, element.type === "datetime-local" ? 16 : value.length);
  }

  state.limit = parsePositiveInteger(params.get("limit"), 25);
  state.offset = parsePositiveInteger(params.get("offset"), 0);
  state.selectedId = getAuditIdFromPath();
}

function showListState(message) {
  elements.listState.hidden = false;
  elements.listState.textContent = message;
}

function hideListState() {
  elements.listState.hidden = true;
  elements.listState.textContent = "";
}

function renderRows() {
  elements.rows.textContent = "";

  if (state.items.length === 0) {
    showListState("没有找到审计日志。");
  } else {
    hideListState();
  }

  for (const item of state.items) {
    const row = makeElement("tr");
    row.classList.toggle("is-selected", item.id === state.selectedId);
    row.tabIndex = -1;

    const createdButton = makeElement("button", "cell-button", formatDate(item.created_at));
    createdButton.type = "button";
    createdButton.title = item.id;
    createdButton.addEventListener("click", () => openDetail(item.id, true));
    appendCell(row, createdButton);
    appendCell(row, makeStatusBadge(item.status));
    appendCell(row, formatAction(item.action));
    appendCell(row, getCustomerField(item, "name") || "-", "strong-cell");
    appendCell(row, getCustomerField(item, "phone") || "-", "mono");
    appendCell(row, shortText(getCustomerField(item, "address"), 18));
    appendCell(row, shortText(item.customer_id), "mono");
    appendCell(row, shortText(item.session_id, 14), "mono");
    appendCell(row, getDisplayVersion(), "mono");
    appendCell(row, String(item.retrieved_memory_count || 0));
    appendCell(row, makeBooleanBadge(item.has_redaction));
    appendCell(row, shortText(item.prompt_hash, 14), "mono");
    appendCell(row, shortText(item.response_hash, 14), "mono");

    row.addEventListener("dblclick", () => openDetail(item.id, true));
    elements.rows.append(row);
  }
}

function renderPagination() {
  const page = Math.floor(state.offset / state.limit) + 1;
  const totalPages = Math.max(1, Math.ceil(state.total / state.limit));
  const from = state.total === 0 ? 0 : state.offset + 1;
  const to = Math.min(state.offset + state.items.length, state.total);

  elements.resultSummary.textContent = `${state.total} 条记录`;
  elements.pageState.textContent = `第 ${page} / ${totalPages} 页，${from}-${to}`;
  elements.prevButton.disabled = state.offset <= 0;
  elements.nextButton.disabled = state.offset + state.limit >= state.total;
}

async function loadList() {
  setConnection("加载中");
  const params = buildQueryParams();
  const payload = await fetchJson(`/api/audit-logs?${params.toString()}`);
  state.items = payload.items || [];
  state.total = payload.total || 0;
  state.limit = payload.limit || state.limit;
  state.offset = payload.offset || 0;
  renderRows();
  renderPagination();
  setConnection("就绪");
}

function makeField(label, value) {
  const field = makeElement("div", "field");
  field.append(makeElement("span", "field-label", label));

  const content = makeElement("span", "field-value");
  if (value instanceof Node) {
    content.append(value);
  } else {
    content.textContent = value === undefined || value === null || value === "" ? "-" : value;
  }

  field.append(content);
  return field;
}

function makeJsonBlock(value) {
  const pre = makeElement("pre", "mono");
  pre.textContent = JSON.stringify(value, null, 2);
  return pre;
}

function renderFieldSection(title, fields) {
  const section = makeElement("section", "detail-section");
  section.append(makeElement("h3", "", title));
  const grid = makeElement("div", "field-grid");
  fields.forEach((field) => grid.append(field));
  section.append(grid);
  return section;
}

function renderMemoryIds(ids) {
  const section = makeElement("section", "detail-section");
  section.append(makeElement("h3", "", "检索到的记忆 ID"));
  if (!ids || ids.length === 0) {
    section.append(makeElement("p", "muted", "没有检索到记忆 ID。"));
    return section;
  }

  const row = makeElement("div", "chip-row");
  ids.forEach((id) => row.append(makeElement("span", "id-chip mono", id)));
  section.append(row);
  return section;
}

function renderMemorySummaries(memories) {
  const section = makeElement("section", "detail-section");
  section.append(makeElement("h3", "", "记忆摘要"));

  if (!memories || memories.length === 0) {
    section.append(makeElement("p", "muted", "没有找到匹配的记忆内容。"));
    return section;
  }

  const list = makeElement("div", "memory-list");
  for (const memory of memories) {
    const item = makeElement("article", "memory-item");
    const meta = makeElement("div", "memory-meta");
    meta.append(makeElement("span", "mono", shortText(memory.id, 18)));
    meta.append(makeElement("span", "", memory.kind || "memory"));
    meta.append(makeElement("span", "", formatDate(memory.created_at)));
    item.append(meta);
    item.append(makeElement("p", "memory-content", memory.content || "-"));
    list.append(item);
  }
  section.append(list);
  return section;
}

function renderJsonDetails(title, value) {
  const section = makeElement("section", "detail-section");
  const details = makeElement("details");
  const summary = makeElement("summary", "", title);
  details.append(summary, makeJsonBlock(value));
  section.append(details);
  return section;
}

function renderDetail(payload) {
  const auditLog = payload.audit_log;
  elements.detailPanel.textContent = "";

  const header = makeElement("div", "detail-header");
  const titleRow = makeElement("div", "detail-title-row");
  const titleBox = makeElement("div");
  titleBox.append(makeElement("p", "eyebrow", "审计详情"));
  titleBox.append(makeElement("h2", "", shortText(auditLog.id, 20)));
  titleRow.append(titleBox, makeStatusBadge(auditLog.status));
  header.append(titleRow);
  header.append(makeElement("div", "mono muted", auditLog.id));
  elements.detailPanel.append(header);

  elements.detailPanel.append(
    renderFieldSection("基本信息", [
      makeField("创建时间", formatFullDate(auditLog.created_at)),
      makeField("动作", formatAction(auditLog.action)),
      makeField("组织 ID", auditLog.org_id),
      makeField("客户 ID", auditLog.customer_id),
      makeField("用户 ID", auditLog.user_id),
      makeField("会话 ID", auditLog.session_id),
      makeField("版本", getDisplayVersion()),
      makeField("状态", makeStatusBadge(auditLog.status)),
    ])
  );

  elements.detailPanel.append(
    renderFieldSection("客户信息", [
      makeField("客户名称", getCustomerField(auditLog, "name")),
      makeField("电话", getCustomerField(auditLog, "phone")),
      makeField("地址", getCustomerField(auditLog, "address")),
    ])
  );
  elements.detailPanel.append(
    renderJsonDetails("客户资料 JSON", getCustomerField(auditLog, "profile") || {})
  );

  elements.detailPanel.append(renderMemoryIds(auditLog.retrieved_memory_ids));
  elements.detailPanel.append(renderMemorySummaries(payload.retrieved_memories));

  elements.detailPanel.append(
    renderFieldSection("提示词 / 回复摘要", [
      makeField("提示词 Hash", auditLog.prompt_hash),
      makeField("回复 Hash", auditLog.response_hash),
    ])
  );

  elements.detailPanel.append(
    renderFieldSection("执行结果", [
      makeField("状态", makeStatusBadge(auditLog.status)),
      makeField("错误代码", auditLog.error_code),
      makeField("错误信息", auditLog.error_message),
    ])
  );

  elements.detailPanel.append(renderJsonDetails("脱敏摘要 JSON", auditLog.redaction_summary));
  elements.detailPanel.append(renderJsonDetails("原始 JSON", payload));
}

function renderDetailLoading() {
  elements.detailPanel.textContent = "";
  const box = makeElement("div", "detail-empty");
  box.append(makeElement("p", "eyebrow", "审计详情"));
  box.append(makeElement("h2", "", "加载中"));
  elements.detailPanel.append(box);
}

function renderDetailError(message) {
  elements.detailPanel.textContent = "";
  const box = makeElement("div", "detail-empty");
  box.append(makeElement("p", "eyebrow", "审计详情"));
  box.append(makeElement("h2", "", "加载失败"));
  box.append(makeElement("p", "muted", message));
  elements.detailPanel.append(box);
}

async function openDetail(id, pushUrl) {
  state.selectedId = id;
  renderRows();
  renderDetailLoading();

  if (pushUrl) {
    updateUrl(`/audit/${encodeURIComponent(id)}`);
  }

  try {
    const payload = await fetchJson(`/api/audit-logs/${encodeURIComponent(id)}`);
    renderDetail(payload);
  } catch (error) {
    renderDetailError(error.message);
  }
}

function buildSessionLogQueryParams() {
  const params = new URLSearchParams();
  const formData = new FormData(elements.sessionLogForm);

  for (const [key, value] of formData.entries()) {
    const normalized = String(value).trim();
    if (normalized) {
      params.set(key, normalized);
    }
  }

  params.set("tab", "session-logs");
  params.set("limit", String(sessionLogState.limit));
  params.set("offset", String(sessionLogState.offset));
  return params;
}

function updateSessionLogUrl() {
  const params = buildSessionLogQueryParams();
  window.history.pushState({}, "", `/audit?${params.toString()}`);
}

function fillSessionLogFormFromUrl() {
  const params = new URLSearchParams(window.location.search);
  for (const element of elements.sessionLogForm.elements) {
    if (!element.name) {
      continue;
    }

    const value = params.get(element.name) || "";
    element.value = value.slice(0, element.type === "datetime-local" ? 16 : value.length);
  }

  sessionLogState.limit = parsePositiveInteger(params.get("limit"), 25);
  sessionLogState.offset = parsePositiveInteger(params.get("offset"), 0);
}

function showSessionLogListState(message) {
  elements.sessionLogListState.hidden = false;
  elements.sessionLogListState.textContent = message;
}

function hideSessionLogListState() {
  elements.sessionLogListState.hidden = true;
  elements.sessionLogListState.textContent = "";
}

function renderSessionLogRows() {
  elements.sessionLogRows.textContent = "";

  if (sessionLogState.items.length === 0) {
    showSessionLogListState("没有找到会话日志。");
  } else {
    hideSessionLogListState();
  }

  for (const item of sessionLogState.items) {
    const row = makeElement("tr");
    row.classList.toggle("is-selected", item.entry_id === sessionLogState.selectedEntryId);
    row.tabIndex = -1;

    const timeButton = makeElement("button", "cell-button", formatDate(item.timestamp));
    timeButton.type = "button";
    timeButton.title = item.entry_id;
    timeButton.addEventListener("click", () => openSessionLogDetail(item.entry_id));

    appendCell(row, timeButton);
    appendCell(row, shortText(item.user_text, 92), "wide-text-cell");
    appendCell(row, shortText(item.assistant_text, 92), "wide-text-cell");
    appendCell(row, item.scene, "strong-cell");
    appendCell(row, item.action, "mono");
    appendCell(row, makeBooleanBadge(item.handoff));
    appendCell(row, makeToolList(item.used_tools), "tool-cell");
    appendCell(row, makeBooleanBadge(item.has_unverified_claim));
    appendCell(row, makeBooleanBadge(item.needs_followup));
    appendCell(row, makeBooleanBadge(item.fabrication_risk));
    appendCell(row, makeBooleanBadge(item.exposed_internal_reasoning));
    appendCell(row, makeQuerySuccessBadge(item.query_tool_success));
    appendCell(row, formatRuleStatus(item.rule_compliance_status));
    appendCell(row, formatNextStepType(item.next_step_type));
    appendCell(row, makeReviewBadge(item.review_status));
    appendCell(row, shortText(item.customer_id, 18), "mono");
    appendCell(row, shortText(item.chat_id, 24), "mono");
    appendCell(row, shortText(item.message_id, 18), "mono");
    appendCell(row, shortText(item.session_id, 18), "mono");
    appendCell(row, shortText(item.remark, 72), "wide-text-cell");

    row.addEventListener("dblclick", () => openSessionLogDetail(item.entry_id));
    elements.sessionLogRows.append(row);
  }
}

function renderSessionLogPagination() {
  const page = Math.floor(sessionLogState.offset / sessionLogState.limit) + 1;
  const totalPages = Math.max(1, Math.ceil(sessionLogState.total / sessionLogState.limit));
  const from = sessionLogState.total === 0 ? 0 : sessionLogState.offset + 1;
  const to = Math.min(
    sessionLogState.offset + sessionLogState.items.length,
    sessionLogState.total
  );

  elements.sessionResultSummary.textContent = `${sessionLogState.total} 条记录`;
  elements.sessionPageState.textContent = `第 ${page} / ${totalPages} 页，${from}-${to}`;
  elements.sessionPrevButton.disabled = sessionLogState.offset <= 0;
  elements.sessionNextButton.disabled =
    sessionLogState.offset + sessionLogState.limit >= sessionLogState.total;
}

async function loadSessionLogs() {
  setConnection("加载会话中");
  const params = buildSessionLogQueryParams();
  params.delete("tab");
  const payload = await fetchJson(`/api/session-logs?${params.toString()}`);
  sessionLogState.items = payload.items || [];
  sessionLogState.total = payload.total || 0;
  sessionLogState.limit = payload.limit || sessionLogState.limit;
  sessionLogState.offset = payload.offset || 0;
  renderSessionLogRows();
  renderSessionLogPagination();
  setConnection("就绪");
}

function renderTextSection(title, value) {
  const section = makeElement("section", "detail-section");
  section.append(makeElement("h3", "", title));
  section.append(makeElement("p", "text-block", value || "-"));
  return section;
}

function makeSelectField(label, name, options, value) {
  const wrapper = makeElement("label");
  wrapper.append(makeElement("span", "", label));
  const select = makeElement("select");
  select.name = name;
  for (const option of options) {
    const optionElement = makeElement("option", "", option.label);
    optionElement.value = option.value;
    optionElement.selected = option.value === value;
    select.append(optionElement);
  }
  wrapper.append(select);
  return wrapper;
}

function makeInputField(label, name, value, placeholder = "") {
  const wrapper = makeElement("label");
  wrapper.append(makeElement("span", "", label));
  const input = makeElement("input");
  input.name = name;
  input.type = "text";
  input.autocomplete = "off";
  input.placeholder = placeholder;
  input.value = value || "";
  wrapper.append(input);
  return wrapper;
}

function makeTextareaField(label, name, value, placeholder = "") {
  const wrapper = makeElement("label", "review-note-field");
  wrapper.append(makeElement("span", "", label));
  const textarea = makeElement("textarea");
  textarea.name = name;
  textarea.rows = 4;
  textarea.placeholder = placeholder;
  textarea.value = value || "";
  wrapper.append(textarea);
  return wrapper;
}

function splitRefs(value) {
  return String(value || "")
    .split(/[,\n，]+/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function applyReviewToForm(form, review) {
  if (!review) {
    form.elements.review_status.value = "unreviewed";
    form.elements.issue_type.value = "";
    form.elements.reviewer.value = "";
    form.elements.rule_refs.value = "";
    form.elements.workflow_ref.value = "";
    form.elements.review_note.value = "";
    return;
  }

  form.elements.review_status.value = review.review_status || "unreviewed";
  form.elements.issue_type.value = review.issue_type || "";
  form.elements.reviewer.value = review.reviewer || "";
  form.elements.rule_refs.value = (review.rule_refs || []).join("，");
  form.elements.workflow_ref.value = review.workflow_ref || "";
  form.elements.review_note.value = review.review_note || "";
}

function setReviewMessage(form, text, isError = false) {
  const message = form.querySelector(".review-message");
  if (!message) {
    return;
  }

  message.textContent = text;
  message.classList.toggle("is-error", isError);
}

function buildReviewPayload(item, form) {
  return {
    session_id: item.session_id,
    message_id: item.message_id,
    chat_id: item.chat_id,
    customer_id: item.customer_id,
    timestamp: item.timestamp,
    scene_id: item.scene_id,
    action_id: item.action_id,
    handoff: Boolean(item.handoff),
    handoff_reason: item.handoff_reason || "",
    query_tool_called: Boolean(item.query_tool_called),
    query_tool_success:
      item.query_tool_success === undefined ? null : item.query_tool_success,
    used_tools: item.used_tools || [],
    fabrication_risk: Boolean(item.fabrication_risk),
    exposed_internal_reasoning: Boolean(item.exposed_internal_reasoning),
    rule_compliance_status: item.rule_compliance_status || "ok",
    review_status: form.elements.review_status.value,
    reviewer: form.elements.reviewer.value.trim() || null,
    review_note: form.elements.review_note.value.trim(),
    issue_type: form.elements.issue_type.value || null,
    rule_refs: splitRefs(form.elements.rule_refs.value),
    workflow_ref: form.elements.workflow_ref.value.trim() || null,
  };
}

async function loadSessionReview(item, form) {
  setReviewMessage(form, "加载复核记录中");
  const params = new URLSearchParams({
    session_id: item.session_id,
    message_id: item.message_id,
  });

  try {
    const payload = await fetchJson(`/api/session-log-reviews?${params.toString()}`);
    applyReviewToForm(form, payload.review);
    setReviewMessage(
      form,
      payload.review
        ? `已加载，最近更新：${formatFullDate(payload.review.updated_at)}`
        : "尚未复核，保存后会写入 ai_session_reviews。"
    );
  } catch (error) {
    setReviewMessage(form, error.message, true);
  }
}

async function saveSessionReview(item, form) {
  setReviewMessage(form, "保存中");
  const payload = buildReviewPayload(item, form);
  const result = await fetchJson("/api/session-log-reviews", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(payload),
  });

  const review = result.review;
  Object.assign(item, {
    review_status: review.review_status,
    reviewer: review.reviewer,
    issue_type: review.issue_type,
    review_note: review.review_note,
    review_updated_at: review.updated_at,
  });
  renderSessionLogRows();
  applyReviewToForm(form, review);
  setReviewMessage(form, `已保存：${formatFullDate(review.updated_at)}`);
}

function renderReviewSection(item) {
  const section = makeElement("section", "detail-section");
  section.append(makeElement("h3", "", "人工复核"));

  const form = makeElement("form", "review-form");
  form.append(
    makeSelectField(
      "复核状态",
      "review_status",
      [
        { value: "unreviewed", label: "未复核" },
        { value: "false_positive", label: "误报" },
        { value: "confirmed_issue", label: "确认问题" },
        { value: "needs_followup", label: "需跟进" },
      ],
      item.review_status || "unreviewed"
    ),
    makeSelectField(
      "问题类型",
      "issue_type",
      [
        { value: "", label: "未选择" },
        { value: "fabrication_risk", label: "编造风险" },
        { value: "exposed_internal_reasoning", label: "内部思考" },
        { value: "tool_error", label: "工具错误" },
        { value: "handoff_issue", label: "转人工问题" },
        { value: "rule_violation", label: "规则违背" },
        { value: "other", label: "其他" },
      ],
      item.issue_type || ""
    ),
    makeInputField("复核人", "reviewer", item.reviewer, "你的名字"),
    makeInputField("规则引用", "rule_refs", "", "rule id，用逗号分隔"),
    makeInputField("Workflow", "workflow_ref", "", "workflow ref"),
    makeTextareaField("复核备注", "review_note", item.review_note, "这条问题为什么成立，或为什么是误报")
  );

  const actions = makeElement("div", "review-actions");
  const saveButton = makeElement("button", "button primary", "保存复核");
  saveButton.type = "submit";
  actions.append(saveButton, makeElement("span", "review-message muted", ""));
  form.append(actions);

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    saveButton.disabled = true;
    try {
      await saveSessionReview(item, form);
    } catch (error) {
      setReviewMessage(form, error.message, true);
    } finally {
      saveButton.disabled = false;
    }
  });

  section.append(form);
  loadSessionReview(item, form);
  return section;
}

function renderSessionLogDetail(item) {
  elements.sessionLogDetailPanel.textContent = "";

  const header = makeElement("div", "detail-header");
  const titleRow = makeElement("div", "detail-title-row");
  const titleBox = makeElement("div");
  titleBox.append(makeElement("p", "eyebrow", "会话详情"));
  titleBox.append(makeElement("h2", "", shortText(item.message_id, 20)));
  titleRow.append(titleBox, makeReviewBadge(item.review_status));
  header.append(titleRow);
  header.append(makeElement("div", "mono muted", item.entry_id));
  elements.sessionLogDetailPanel.append(header);

  elements.sessionLogDetailPanel.append(
    renderFieldSection("基本信息", [
      makeField("时间", formatFullDate(item.timestamp)),
      makeField("场景", item.scene),
      makeField("场景 ID", item.scene_id),
      makeField("动作", item.action),
      makeField("动作 ID", item.action_id),
      makeField("聊天 ID", item.chat_id),
      makeField("客户 ID", item.customer_id),
      makeField("消息 ID", item.message_id),
      makeField("会话 ID", item.session_id),
    ])
  );

  elements.sessionLogDetailPanel.append(
    renderFieldSection("回复依据", [
      makeField("是否调用查询工具", makeBooleanBadge(item.query_tool_called)),
      makeField("查询是否成功", makeQuerySuccessBadge(item.query_tool_success)),
      makeField("使用工具", makeToolList(item.used_tools)),
      makeField("工具错误摘要", item.tool_error_summary),
      makeField("证据摘要", item.evidence_summary),
    ])
  );

  elements.sessionLogDetailPanel.append(
    renderFieldSection("判断依据", [
      makeField("场景", item.scene),
      makeField("场景 ID", item.scene_id),
      makeField("动作", item.action),
      makeField("动作 ID", item.action_id),
      makeField("判断依据", item.decision_basis),
      makeField("规则状态", formatRuleStatus(item.rule_compliance_status)),
      makeField("编造风险", makeBooleanBadge(item.fabrication_risk)),
      makeField("内部思考", makeBooleanBadge(item.exposed_internal_reasoning)),
    ])
  );

  elements.sessionLogDetailPanel.append(
    renderFieldSection("转人工与下一步", [
      makeField("转人工", makeBooleanBadge(item.handoff)),
      makeField("转人工原因", item.handoff_reason),
      makeField("下一步", formatNextStepType(item.next_step_type)),
      makeField("未核验声明", makeBooleanBadge(item.has_unverified_claim)),
      makeField("需要跟进", makeBooleanBadge(item.needs_followup)),
      makeField("备注", item.remark),
    ])
  );

  elements.sessionLogDetailPanel.append(renderReviewSection(item));

  elements.sessionLogDetailPanel.append(renderTextSection("用户文本", item.user_text));
  elements.sessionLogDetailPanel.append(renderTextSection("助手文本", item.assistant_text));
  elements.sessionLogDetailPanel.append(renderJsonDetails("原始 JSON", item));
}

function renderSessionLogEmptyDetail() {
  elements.sessionLogDetailPanel.textContent = "";
  const box = makeElement("div", "detail-empty");
  box.append(makeElement("p", "eyebrow", "会话详情"));
  box.append(makeElement("h2", "", "请选择一条会话记录"));
  elements.sessionLogDetailPanel.append(box);
}

function openSessionLogDetail(entryId) {
  sessionLogState.selectedEntryId = entryId;
  renderSessionLogRows();
  const item = sessionLogState.items.find((entry) => entry.entry_id === entryId);
  if (item) {
    renderSessionLogDetail(item);
  } else {
    renderSessionLogEmptyDetail();
  }
}

async function refreshSessionLogs() {
  fillSessionLogFormFromUrl();

  try {
    await loadSessionLogs();
    if (sessionLogState.selectedEntryId) {
      openSessionLogDetail(sessionLogState.selectedEntryId);
    }
  } catch (error) {
    setConnection("错误", true);
    showSessionLogListState(error.message);
    elements.sessionLogRows.textContent = "";
    sessionLogState.items = [];
    sessionLogState.total = 0;
    renderSessionLogPagination();
  }
}

async function refresh() {
  fillFormFromUrl();

  try {
    await loadList();
    if (state.selectedId) {
      await openDetail(state.selectedId, false);
    }
  } catch (error) {
    setConnection("错误", true);
    showListState(error.message);
    elements.rows.textContent = "";
    state.items = [];
    state.total = 0;
    renderPagination();
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  const isSessionLogs = tab === "session-logs";

  elements.auditView.hidden = isSessionLogs;
  elements.sessionLogsView.hidden = !isSessionLogs;

  for (const button of elements.tabButtons) {
    button.classList.toggle("is-active", button.dataset.tab === tab);
  }
}

async function refreshActiveTab() {
  if (state.activeTab === "session-logs") {
    await refreshSessionLogs();
  } else {
    await refresh();
  }
}

async function handlePopState() {
  setActiveTab(getActiveTabFromUrl());
  await refreshActiveTab();
}

async function initialize() {
  setActiveTab(getActiveTabFromUrl());
  await refreshActiveTab();
}

for (const button of elements.tabButtons) {
  button.addEventListener("click", async () => {
    const nextTab = button.dataset.tab;
    if (nextTab === state.activeTab) {
      return;
    }

    setActiveTab(nextTab);
    if (nextTab === "session-logs") {
      window.history.pushState({}, "", "/audit?tab=session-logs");
      sessionLogState.offset = 0;
      sessionLogState.selectedEntryId = null;
      await refreshSessionLogs();
    } else {
      window.history.pushState({}, "", "/audit");
      await refresh();
    }
  });
}

elements.form.addEventListener("submit", async (event) => {
  event.preventDefault();
  state.offset = 0;
  state.selectedId = null;
  updateUrl("/audit");
  await refresh();
});

elements.resetButton.addEventListener("click", async () => {
  elements.form.reset();
  state.offset = 0;
  state.selectedId = null;
  window.history.pushState({}, "", "/audit");
  await refresh();
});

elements.refreshButton.addEventListener("click", refreshActiveTab);

elements.prevButton.addEventListener("click", async () => {
  state.offset = Math.max(0, state.offset - state.limit);
  updateUrl(window.location.pathname);
  await refresh();
});

elements.nextButton.addEventListener("click", async () => {
  state.offset += state.limit;
  updateUrl(window.location.pathname);
  await refresh();
});

elements.sessionLogForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  sessionLogState.offset = 0;
  sessionLogState.selectedEntryId = null;
  updateSessionLogUrl();
  await refreshSessionLogs();
});

elements.sessionResetButton.addEventListener("click", async () => {
  elements.sessionLogForm.reset();
  sessionLogState.offset = 0;
  sessionLogState.selectedEntryId = null;
  window.history.pushState({}, "", "/audit?tab=session-logs");
  renderSessionLogEmptyDetail();
  await refreshSessionLogs();
});

elements.sessionPrevButton.addEventListener("click", async () => {
  sessionLogState.offset = Math.max(0, sessionLogState.offset - sessionLogState.limit);
  updateSessionLogUrl();
  await refreshSessionLogs();
});

elements.sessionNextButton.addEventListener("click", async () => {
  sessionLogState.offset += sessionLogState.limit;
  updateSessionLogUrl();
  await refreshSessionLogs();
});

window.addEventListener("popstate", handlePopState);

initialize();
