const state = {
  items: [],
  total: 0,
  limit: 25,
  offset: 0,
  selectedId: null,
};

const DISPLAY_VERSION = "yelopack_v1";

const elements = {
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
};

function getAuditIdFromPath() {
  const match = window.location.pathname.match(/^\/audit\/([^/]+)$/);
  return match ? decodeURIComponent(match[1]) : null;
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

async function fetchJson(url) {
  const response = await fetch(url, {
    headers: { accept: "application/json" },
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

elements.refreshButton.addEventListener("click", refresh);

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

window.addEventListener("popstate", refresh);

refresh();
