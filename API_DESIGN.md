# Customer Context API Design (MVP)

本文档定义客户上下文数据库的第一版普通 API 草案。

目标：

- 先让服务层可调用
- 明确 `org_id` / `customer_id` 的传递与校验边界
- 为后续 MCP Server 封装保留稳定接口

当前阶段不追求大而全，只覆盖 MVP 必需能力。

---

## 1. 设计原则

### 1.1 租户隔离优先
所有接口都必须显式携带或在服务端上下文中解析出 `org_id`。

约束：

- 不允许跨 `org_id` 读写
- 不允许只用 `customer_id` 查询而忽略 `org_id`
- 不允许 agent 直接决定数据库查询条件

### 1.2 服务层统一封装数据库访问
Agent、业务逻辑层、后续 MCP 工具都只能调用服务接口，不直接连数据库。

### 1.3 MVP 先做 append-only memory
当前 `customer_memories` 主要按追加写入使用，避免复杂更新逻辑。

### 1.4 先普通 API，后 MCP
当前先沉淀 HTTP / service 接口；稳定后再映射为 MCP 工具。

### 1.5 模型上下文最小脱敏边界

客户主资料 `customers.profile` 属于业务资料层，可以保存原始手机号、邮箱等客户专属敏感信息。

`customer_memories.content` 和 `/agent/customer-context` 属于模型上下文层，不向模型提供原始手机号、邮箱：

- 写入 `append_customer_memory` 时，`content` 会保存为脱敏文本
- 服务层不会把 `[PHONE_1]`、`[EMAIL_1]` 这类占位符还原成原始值
- `/agent/customer-context` 返回前会对 `customer.profile`、memory 内容和 memory metadata 做防御性脱敏

---

## 2. 领域对象

### 2.1 Customer
客户主档案。

核心字段：

- `id`
- `org_id`
- `name`
- `profile`
- `created_at`

### 2.2 CustomerMemory
客户历史记录 / 记忆。

核心字段：

- `id`
- `org_id`
- `customer_id`
- `kind`
- `content`
- `metadata`
- `embedding`
- `created_at`

说明：

- 当前 MVP 下，`kind` 可取 `note` / `conversation` / `summary`
- `embedding` 可为空，允许先写入、后补向量

---

## 3. 接口列表

MVP 先定义 5 个接口：

1. `create_customer`
2. `get_customer`
3. `append_customer_memory`
4. `search_customer_memories`
5. `get_agent_customer_context`

---

## 4. API 详细设计

## 4.1 create_customer

创建客户主档案。

### HTTP

```http
POST /customers
```

### Request

```json
{
  "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
  "name": "张三",
  "profile": {
    "phone": "13800000000",
    "city": "Shanghai",
    "tags": ["vip", "renewal-risk"]
  }
}
```

### Request 字段说明

- `org_id`: 必填，租户 ID
- `name`: 必填，客户名称
- `profile`: 可选，结构化客户资料；默认 `{}`
- `user_id`: 可选，写入审计日志
- `session_id`: 可选，写入审计日志

### Response

```json
{
  "customer": {
    "id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
    "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
    "name": "张三",
    "profile": {
      "phone": "13800000000",
      "city": "Shanghai",
      "tags": ["vip", "renewal-risk"]
    },
    "created_at": "2026-04-29T03:20:00.000Z"
  }
}
```

### 服务层规则

- 校验 `org_id` 合法性
- `name` 不能为空
- `profile` 必须是 JSON object
- `profile.phone` / `profile.email` 等客户资料字段可以保存原始值，供业务工具受控使用
- 不允许客户端指定 `id`
- 成功创建后写入 `ai_audit_logs`，`action=create_customer`

---

## 4.2 get_customer

读取单个客户主档案。

### HTTP

```http
GET /customers/{customer_id}?org_id={org_id}
```

### Response

```json
{
  "customer": {
    "id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
    "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
    "name": "张三",
    "profile": {
      "phone": "13800000000",
      "city": "Shanghai",
      "tags": ["vip", "renewal-risk"]
    },
    "created_at": "2026-04-29T03:20:00.000Z"
  }
}
```

### 服务层规则

- 必须同时使用 `org_id` 和 `customer_id` 查询
- 查询条件应等价于：

```sql
where org_id = $1 and id = $2
```

- 若不存在，返回 `404`
- 不允许忽略 `org_id`

---

## 4.3 append_customer_memory

为指定客户追加一条记忆。

### HTTP

```http
POST /customer-memories
```

### Request

```json
{
  "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
  "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
  "kind": "note",
  "content": "客户提到下个月可能续费，但对价格敏感。",
  "metadata": {
    "source": "agent",
    "conversation_id": "conv_001",
    "importance": "high"
  },
  "embedding": [0.12, -0.03, 0.44]
}
```

### Request 字段说明

- `org_id`: 必填
- `customer_id`: 必填
- `kind`: 必填，建议限制在白名单内
- `content`: 必填，输入可以是原始文本或上游占位符文本；服务层只保存脱敏后的文本
- `metadata`: 可选，默认 `{}`
- `embedding`: 可选；允许为空，后续异步补写
- `user_id`: 可选，写入审计日志
- `session_id`: 可选，写入审计日志

### Response

```json
{
  "memory": {
    "id": "53a47c70-b83d-4b40-a628-c804857f3333",
    "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
    "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
    "kind": "note",
    "content": "客户提到下个月可能续费，但对价格敏感。",
    "metadata": {
      "source": "agent",
      "conversation_id": "conv_001",
      "importance": "high"
    },
    "created_at": "2026-04-29T03:30:00.000Z"
  }
}
```

### 服务层规则

- 插入前必须校验客户存在，并且属于同一 `org_id`
- 允许依赖数据库联合外键兜底，但服务层也应先做显式校验
- `kind` 建议白名单：
  - `note`
  - `conversation`
  - `summary`
- `content` 不能为空
- `content` 入库前会脱敏手机号和邮箱，不会把占位符恢复成原始值
- `metadata` 会递归脱敏手机号和邮箱，避免 memory 附属信息泄露到模型上下文
- `embedding` 如果传入，维度必须与数据库配置一致
- 成功追加后写入 `ai_audit_logs`，`action=append_customer_memory`

---

## 4.4 search_customer_memories

对单个客户执行语义检索。

### HTTP

```http
POST /customer-memories/search
```

### Request

```json
{
  "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
  "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
  "query_embedding": [0.08, -0.21, 0.39],
  "match_count": 8
}
```

### Response

```json
{
  "items": [
    {
      "id": "53a47c70-b83d-4b40-a628-c804857f3333",
      "content": "客户提到下个月可能续费，但对价格敏感。",
      "metadata": {
        "source": "agent",
        "conversation_id": "conv_001",
        "importance": "high"
      },
      "similarity": 0.92,
      "created_at": "2026-04-29T03:30:00.000Z"
    }
  ]
}
```

### 服务层规则

- 仅允许按单个 `customer_id` 搜索
- 必须显式传入 `org_id`
- `match_count` 默认 8，建议限制最大值，例如 `20`
- `query_embedding` 维度必须匹配数据库配置
- 服务层内部调用：

```sql
select * from search_customer_memories($1, $2, $3, $4)
```

---

## 4.5 get_agent_customer_context

第一版 Agent 上下文入口。它不做完整 Trust Layer，只负责给 Agent 返回当前客户的资料和 memory。

V1 目标是先跑通 Agent 调用客户数据库的闭环：

- 当前客户校验
- 当前客户资料读取
- 当前客户 memory 检索
- 没有 embedding 时返回最近 memory
- 始终强制 `org_id` + `customer_id`

### HTTP

```http
POST /agent/customer-context
```

### Request

有 `query_embedding` 时，执行语义检索：

```json
{
  "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
  "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
  "query_embedding": [0.08, -0.21, 0.39],
  "match_count": 8
}
```

没有 `query_embedding` 时，返回最近 memory：

```json
{
  "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
  "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
  "memory_limit": 8
}
```

### Request 字段说明

- `org_id`: 必填
- `customer_id`: 必填
- `query_embedding`: 可选；传入时用于语义检索当前客户 memory
- `match_count`: 可选，默认 8，最大 20
- `memory_limit`: 可选，未传 `query_embedding` 时生效，默认 8，最大 20
- `user_id`: 可选，写入审计日志
- `session_id`: 可选，写入审计日志

说明：实际请求里的 `query_embedding` 维度必须匹配数据库配置，当前为 1536 维。

### Response

```json
{
  "customer": {
    "id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
    "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
    "name": "张三",
    "profile": {
      "phone": "[REDACTED_PHONE]",
      "email": "[REDACTED_EMAIL]",
      "city": "Shanghai"
    },
    "created_at": "2026-04-29T03:20:00.000Z"
  },
  "memories": [
    {
      "id": "53a47c70-b83d-4b40-a628-c804857f3333",
      "content": "客户提到下个月可能续费，但对价格敏感。",
      "metadata": {
        "source": "agent"
      },
      "similarity": 0.92,
      "created_at": "2026-04-29T03:30:00.000Z"
    }
  ],
  "retrieval": {
    "mode": "semantic",
    "match_count": 8,
    "returned_count": 1
  }
}
```

### 服务层规则

- 必须校验客户存在且属于当前 `org_id`
- 只允许检索当前 `customer_id` 的 memory
- 不调用外部 LLM
- 不做 prompt 构建
- 不做完整 Trust Layer 和 action guard
- 返回数据只作为 Agent 的当前客户上下文，且会对 `customer.profile`、`memories.content`、`memories.metadata` 做模型安全脱敏
- 成功返回后写入 `ai_audit_logs`，`action=get_agent_customer_context`
- 审计记录里的 `retrieved_memory_ids` 来自本次返回前实际检索到的 memory ID

---

## 4.6 ai_audit_logs 自动写入

当前 V1 API 会为关键成功动作写入 `ai_audit_logs`，方便 `/audit` 页面复盘。

自动写入动作：

- `create_customer`
- `append_customer_memory`
- `get_agent_customer_context`

审计记录约定：

- `model` 固定为业务版本 `yelopack_v1`
- `status` 当前成功路径写 `success`
- `prompt_hash` / `response_hash` 当前为 `null`
- `redaction_summary` 记录本次脱敏和检索摘要
- `retrieved_memory_ids` 在读取上下文时记录本次检索到的 memory ID

错误路径审计暂未接入，后续可以在事务和错误边界明确后补。

---

## 5. 错误码建议

统一错误结构：

```json
{
  "error": {
    "code": "CUSTOMER_NOT_FOUND",
    "message": "customer not found in current org"
  }
}
```

建议错误码：

- `INVALID_ARGUMENT`
- `UNAUTHORIZED_ORG_SCOPE`
- `CUSTOMER_NOT_FOUND`
- `MEMORY_NOT_FOUND`
- `EMBEDDING_DIMENSION_MISMATCH`
- `INTERNAL_ERROR`

HTTP 状态建议：

- `400` 参数错误
- `401` 未认证
- `403` org scope 不合法
- `404` 资源不存在
- `409` 冲突
- `500` 服务内部错误

---

## 6. 服务层校验建议

### 6.1 org_id 来源
推荐顺序：

1. 优先从认证上下文解析
2. 若当前阶段尚无认证体系，可临时从请求体传入
3. 进入正式环境后，逐步收敛为“请求体不再直接信任 org_id，而是由鉴权上下文注入”

### 6.2 customer_id 校验
任何读取 / 写入 customer memory 的接口都必须：

- 先确认 `customer_id` 存在
- 再确认其归属 `org_id` 与当前上下文一致

### 6.3 embedding 维度校验
建议在服务层配置一个统一常量：

```text
EMBEDDING_DIMENSION = 1536
```

所有写入和检索都先校验长度，再调用数据库。

---

## 7. 推荐调用流程

### 7.1 写入记忆

```text
1. 业务层拿到当前 org_id
2. 确定 customer_id
3. 生成或延迟生成 embedding
4. 调 append_customer_memory
5. 返回 memory id
```

### 7.2 读取上下文用于 Agent

```text
1. 业务层拿到当前 org_id 和 customer_id
2. 如果有 embedding，调 get_agent_customer_context 做语义检索
3. 如果还没有 embedding，调 get_agent_customer_context 取最近 memory
4. 把 customer + memories 传给 agent
5. agent 回复后，把重要新信息写回 customer_memories
```

---

## 8. 下一阶段建议

当前 API 草案完成后，下一步建议按顺序推进：

1. 接 OpenClaw / WeCom 的客户识别
2. 接 embedding 生成
3. 把重要对话事实写回 memory
4. 再考虑是否拆出 `customer_summaries`
5. V2 再补 Trust Layer

---

## 9. 后续演进到 MCP 的映射

当前 API 未来可以一一映射为 MCP 工具：

- `create_customer`
- `get_customer_profile`
- `get_agent_customer_context`
- `append_customer_memory`
- `search_customer_memories`

这样可以保证：

- 数据库结构不需要重做
- 服务层逻辑可以复用
- 只是在协议层从 HTTP 扩展到 MCP
