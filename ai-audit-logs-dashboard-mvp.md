# ai_audit_logs Dashboard MVP 方案草图

## 1. 目标

做一个 **轻量可复盘的审计 dashboard**，用于查看：

- 一次 agent 回复是怎么发生的
- 用了哪些 memory
- 是否 success / blocked / error
- 哪些 case 值得复查
- 后续为 V2 trust layer 留接口

目标不是完整后台，先做成一个内部可用的 debug / review UI。

---

## 2. 适用阶段

当前适合做 **MVP**，原因：

- `ai_audit_logs` 未来一定会变多
- 纯表查阅不适合人工复盘
- 但字段和流程可能还会变，所以先做轻量版本最稳

---

## 3. MVP 页面结构

### A. Audit 列表页

路径建议：

- `/audit`
- 或 `/dashboard/audit`

用途：

- 快速浏览最近的 audit 记录
- 支持筛选
- 支持点进详情

列表列建议：

- `created_at`
- `status`
- `action`
- `org_id`
- `customer_id`
- `session_id`
- `model`
- `retrieved_memory_count`
- `has_redaction`
- `prompt_hash`
- `response_hash`

筛选条件建议：

- 时间范围
- `status`：success / blocked / error
- `action`
- `customer_id`
- `session_id`
- `org_id`

排序：

- 默认按 `created_at desc`

### B. Audit 详情页

路径建议：

- `/audit/:id`

用途：

看单条 audit 的完整复盘。

建议分 6 个区块：

#### 1) 基本信息

- audit id
- created_at
- org_id
- customer_id
- user_id
- session_id
- action
- model
- status

#### 2) 检索信息

- retrieved_memory_ids
- retrieved memory 数量
- 如能关联，展示 memory 内容摘要

#### 3) Prompt / Response 摘要

MVP 不一定展示全文，先展示：

- prompt hash
- response hash
- prompt preview（如后续有存）
- response preview（如后续有存）

#### 4) 脱敏信息

- redaction_summary
- 是否命中脱敏
- 脱敏统计摘要

#### 5) 执行结果

- success / blocked / error
- error message（如果有）

#### 6) 原始 JSON

- 可折叠展示完整记录

---

## 4. MVP 必做功能

### 必做

1. 列表页
2. 详情页
3. 基础筛选
4. status 彩色标识
5. retrieved memory 数量展示
6. 原始 JSON 折叠区
7. 详情页支持展示关联 memory 摘要

### 可以暂时不做

1. 登录权限系统
2. 多维统计图表
3. 全文检索
4. prompt/response 大文本 diff
5. 风险评分系统
6. 批量操作

---

## 5. 数据接口建议

### 列表接口

`GET /api/audit-logs`

query 参数建议：

- `status`
- `action`
- `customer_id`
- `session_id`
- `org_id`
- `from`
- `to`
- `limit`
- `offset`

返回字段：

```json
{
  "items": [
    {
      "id": "uuid",
      "created_at": "2026-05-12T06:35:21.000Z",
      "org_id": "uuid",
      "customer_id": "uuid",
      "session_id": "string",
      "action": "customer_reply",
      "model": "gpt-5.4",
      "status": "success",
      "retrieved_memory_ids": ["uuid1", "uuid2"],
      "redaction_summary": {
        "masked_fields": 1
      },
      "prompt_hash": "xxx",
      "response_hash": "yyy"
    }
  ],
  "total": 123
}
```

### 详情接口

`GET /api/audit-logs/:id`

返回：

- audit log 全量字段
- 可选附带 `retrieved_memories` 详情

---

## 6. UI 草图

### 列表页

```text
+--------------------------------------------------------------+
| Audit Logs                                                   |
| [status] [action] [customer_id] [session_id] [date range]    |
+--------------------------------------------------------------+
| 时间        | 状态    | action        | customer | memory | ...|
| 05-12 14:20 | success | customer_reply| xxx      | 2      | 查看|
| 05-12 14:18 | blocked | send_message  | xxx      | 1      | 查看|
| 05-12 14:15 | error   | context_fetch | yyy      | 0      | 查看|
+--------------------------------------------------------------+
```

### 详情页

```text
Audit Detail
------------------------------------------------
基本信息
- status: success
- action: customer_reply
- model: gpt-5.4
- customer_id: xxx
- session_id: xxx

检索到的 memory
- memory 1: ...
- memory 2: ...

脱敏信息
- masked_fields: 1

执行结果
- success

原始 JSON
{ ... }
```

---

## 7. 页面风格建议

建议直接复用现在 customer dashboard 的风格：

- 深色背景
- 卡片布局
- status badge
- 可折叠 raw json
- memory 卡片高亮

这样 codex 做起来快，而且和现有 dashboard 一致。

---

## 8. 实现建议

### 前端

最省事方案：

- 直接生成一个服务端渲染 HTML
- 或一个简单静态页面 + fetch API

### 后端

在 customer 项目里补 2 个接口即可：

- `GET /api/audit-logs`
- `GET /api/audit-logs/:id`

### SQL 建议

列表查询先只做：

- 倒序
- limit/offset
- where 条件拼接

如果 `retrieved_memory_ids` 是数组，可在后端直接算：

- `retrieved_memory_count = array_length(...)`

---

## 9. 字段优先级

### P0 必看字段

- `id`
- `created_at`
- `org_id`
- `customer_id`
- `session_id`
- `action`
- `model`
- `status`
- `retrieved_memory_ids`
- `redaction_summary`

### P1 可后补

- prompt preview
- response preview
- duration
- token usage
- risk tags

---

## 10. 给 Codex 的任务描述

在 `/Users/shengliangqian/Documents/customer/` 里实现一个 `ai_audit_logs dashboard MVP`。
目标是内部调试和复盘，不是正式后台。

请新增：

1. `GET /api/audit-logs`
2. `GET /api/audit-logs/:id`
3. 一个轻量 dashboard 页面（建议 `/audit`）

MVP 要求：

- 列表页展示 audit 基本字段
- 支持按 `status/action/customer_id/session_id/date range` 筛选
- 详情页展示：
  - 基本信息
  - retrieved_memory_ids
  - 如可行，关联 memory 摘要
  - redaction_summary
  - status / error
  - 原始 JSON
- UI 风格尽量复用现有 customer dashboard 的深色卡片风格
- 不做登录、不做复杂图表、不做完整后台

请优先做可运行 MVP，并附带最短启动和访问说明。
