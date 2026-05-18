# Customer Context Database

本目录用于本地运行客户上下文数据库：Postgres + pgvector。

用途：

- 存客户信息
- 存客户历史记录 / 记忆
- 支持按客户隔离的向量检索
- 后续可以直接接入后端 API 或 MCP server

## 快速开始

如果你只是想在本机把数据库、API 和 audit 网页快速跑起来，直接按下面执行：

```bash
colima start
cd /Users/shengliangqian/Documents/customer
docker-compose up -d
```

检查是否正常：

```bash
docker-compose ps
curl http://localhost:3000/health
```

打开：

```text
Audit Dashboard: http://localhost:3000/audit
API Health: http://localhost:3000/health
```

说明：

- 当前项目会起两个容器：`customer-api` 和 `customer-postgres`
- `customer-api` 负责网页和 API
- `customer-postgres` 负责数据库
- 如果你刚改过代码或 Dockerfile，再使用 `docker-compose up -d --build`
- 如果只是重启电脑后恢复服务，通常 `docker-compose up -d` 就够了

Audit Dashboard 的详细说明见：

```text
/Users/shengliangqian/Documents/customer/AUDIT_DASHBOARD_README.md
```

## 目录结构

```text
/Users/shengliangqian/Documents/customer
├── docker-compose.yml
└── docker
    └── postgres
        ├── init.sql
        └── migrations
            ├── 001_tenant_isolation.sql
            └── 002_ai_audit_logs.sql
```

## Docker 镜像源

当前 Colima 的 Docker registry mirror 已配置为：

```yaml
docker:
  registry-mirrors:
    - https://docker.1ms.run
```

配置文件位置：

```bash
/Users/shengliangqian/.colima/default/colima.yaml
```

如果修改镜像源，需要重启 Colima：

```bash
colima stop
colima start
```

查看是否生效：

```bash
docker info
```

输出里应包含：

```text
Registry Mirrors:
  https://docker.1ms.run/
```

## 重启电脑后启动

重启电脑后，本地 Docker 运行时由 Colima 提供。先启动 Colima：

```bash
colima start
```

然后启动本项目的 Postgres 和 API：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose up -d
```

如果系统找不到 `docker-compose`，使用完整路径：

```bash
cd /Users/shengliangqian/Documents/customer
/opt/homebrew/bin/docker-compose up -d
```

查看服务状态：

```bash
docker-compose ps
```

预期应看到：

```text
customer-postgres   healthy
customer-api        healthy
```

验证 Postgres：

```bash
docker exec customer-postgres pg_isready -U app_user -d customer_context
```

验证 API：

```bash
curl http://localhost:3000/health
```

说明：

- `docker-compose.yml` 里已经设置了 `restart: unless-stopped`
- 只要 Colima 启动，之前没有手动 `docker-compose down` 的容器通常会自动恢复
- 重启后再跑一遍 `docker-compose up -d` 是安全的，它会复用已有容器和数据卷
- 当前项目会起两个容器：
  - `customer-api`：Express HTTP 服务，负责 API 和 `/audit` 网页
  - `customer-postgres`：Postgres 数据库，负责存储 customers、memories、audit logs

### 重启后最快恢复命令

如果只是重启电脑后想最快把网页和 API 恢复起来，通常执行下面三步就够了：

```bash
colima start
cd /Users/shengliangqian/Documents/customer
docker-compose up -d
```

然后检查：

```bash
docker-compose ps
curl http://localhost:3000/health
```

打开网页：

```text
http://localhost:3000/audit
```

说明：

- `docker-compose up -d` 用于正常恢复已有容器
- 只有在修改了代码或 Dockerfile 后，才需要 `docker-compose up -d --build`
- 页面能打开，说明 `customer-api` 已经在监听 `3000`
- 页面中的数据来自数据库，每次打开页面、点 `Refresh`、改筛选时都会重新查询数据库

### 可选：让 Colima 开机自启

如果希望每次开机后自动启动 Colima：

```bash
brew services start colima
```

关闭 Colima 开机自启：

```bash
brew services stop colima
```

即使开启了 Colima 自启，仍建议重启后用下面命令确认服务状态：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose ps
```

## 启动数据库

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose up -d
```

查看状态：

```bash
docker-compose ps
```

健康状态应类似：

```text
customer-postgres   pgvector/pgvector:pg16   Up ... (healthy)
```

## 停止数据库

停止容器但保留数据：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose down
```

停止并删除本地数据库数据卷：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose down -v
```

注意：`down -v` 会删除数据库数据，只适合需要重置本地开发环境时使用。

## 数据库连接

本地连接串：

```bash
postgresql://app_user:app_password@localhost:5432/customer_context
```

连接信息：

```text
host: localhost
port: 5432
database: customer_context
user: app_user
password: app_password
```

进入 psql：

```bash
docker exec -it customer-postgres psql -U app_user -d customer_context
```

## 初始化内容

`docker/postgres/init.sql` 会在数据库第一次初始化时执行。

当前会创建：

- `vector` extension
- `pgcrypto` extension
- `customers` 表
- `customer_memories` 表
- `ai_audit_logs` 表（记录关键 API 动作，供 `/audit` 复盘）
- `customers_org_id_id_unique` 联合唯一约束
- `customer_memories_org_customer_fk` 联合外键约束
- `customer_memories_scope_idx` 索引
- `customer_memories_embedding_idx` HNSW 向量索引
- `ai_audit_logs_scope_idx` 索引（V2 预留）
- `search_customer_memories` 检索函数

注意：初始化 SQL 只会在数据库数据卷第一次创建时执行。修改 `init.sql` 后如果想重新初始化，需要执行：

```bash
docker-compose down -v
docker-compose up -d
```

如果不想删除已有本地数据，可以执行迁移：

```bash
docker exec -i customer-postgres psql -U app_user -d customer_context \
  < /Users/shengliangqian/Documents/customer/docker/postgres/migrations/001_tenant_isolation.sql

docker exec -i customer-postgres psql -U app_user -d customer_context \
  < /Users/shengliangqian/Documents/customer/docker/postgres/migrations/002_ai_audit_logs.sql
```

## 验证安装

检查扩展：

```bash
docker exec customer-postgres psql -U app_user -d customer_context \
  -c "select extname, extversion from pg_extension where extname in ('vector', 'pgcrypto');"
```

预期包含：

```text
vector
pgcrypto
```

检查表：

```bash
docker exec customer-postgres psql -U app_user -d customer_context \
  -c "select table_name from information_schema.tables where table_schema = 'public' order by table_name;"
```

预期包含：

```text
customers
customer_memories
ai_audit_logs
```

检查搜索函数：

```bash
docker exec customer-postgres psql -U app_user -d customer_context \
  -c "select proname from pg_proc where proname = 'search_customer_memories';"
```

## 数据模型

### customers

客户主表。

关键字段：

- `id`: 客户 ID
- `org_id`: 组织 / 租户 ID
- `name`: 客户名称
- `profile`: 客户结构化资料，JSON；业务资料层允许保存原始手机号、邮箱等客户专属敏感信息
- `created_at`: 创建时间

约束：

- `id` 是主键
- `(org_id, id)` 有联合唯一约束，用于支撑跨表租户隔离

### customer_memories

客户历史记录 / 记忆表。

关键字段：

- `id`: 记忆 ID
- `org_id`: 组织 / 租户 ID
- `customer_id`: 客户 ID
- `kind`: 记录类型，例如 `note`、`conversation`、`summary`
- `content`: 脱敏后的记忆文本；服务层写入前会替换手机号和邮箱
- `metadata`: 附加信息，JSON；作为 memory 附属信息会递归脱敏手机号和邮箱
- `embedding`: 向量，当前维度为 `1536`
- `created_at`: 创建时间

约束：

- `(org_id, customer_id)` 通过联合外键引用 `customers(org_id, id)`
- 这可以防止 memory 的 `org_id` 和 customer 所属 `org_id` 不一致

### ai_audit_logs

V2 Trust Layer 预留审计日志表。

关键字段：

- `id`: 审计 ID
- `org_id`: 组织 / 租户 ID
- `customer_id`: 客户 ID
- `user_id`: 调用用户 ID，可为空
- `session_id`: 会话 ID，可为空
- `action`: 动作名称
- `model`: 使用的模型或本地 provider 名称
- `prompt_hash`: prompt 的 SHA-256 hash
- `response_hash`: 响应的 SHA-256 hash
- `redaction_summary`: 脱敏统计
- `retrieved_memory_ids`: 本次使用的 memory ID
- `status`: `success` / `blocked` / `error`
- `created_at`: 创建时间

当前 Agent DB V1 会在这些成功动作后自动写入审计记录：

- `create_customer`
- `append_customer_memory`
- `get_agent_customer_context`

完整 prompt/response 审计、action guard 和风险评分仍放到 V2 Trust Layer。

## 隐私边界

- `customers.profile` 是业务资料层，可以保存原始 `phone` / `email`，用于创建客户、CRM 同步等受控业务工具。
- `append_customer_memory` 写入的是模型记忆层，`content` 入库前会脱敏手机号和邮箱，不会把 `[PHONE_1]`、`[EMAIL_1]` 这类占位符恢复成原始值。
- `/agent/customer-context` 是给模型消费的上下文入口，返回前会对 `customer.profile`、`memories.content`、`memories.metadata` 做防御性脱敏。

## 向量维度

当前配置：

```sql
embedding vector(1536)
```

这适合 1536 维 embedding 模型。后续如果换成其他维度的 embedding 模型，需要同步修改：

- `customer_memories.embedding`
- `search_customer_memories` 函数里的 `vector(1536)`
- HNSW 向量索引

## 本地 API 服务

本目录现在也包含一个最小 HTTP API 服务，覆盖 `API_DESIGN.md` 中定义的 5 个 MVP 接口：

- `POST /customers`
- `GET /customers/{customer_id}?org_id={org_id}`
- `POST /customer-memories`
- `POST /customer-memories/search`
- `POST /agent/customer-context`

启动 Postgres 和 API：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose up -d --build
```

API 默认监听：

```text
http://localhost:3000
```

健康检查：

```bash
curl http://localhost:3000/health
```

### Audit Dashboard

当前项目还提供一个轻量审计页面：

```text
http://localhost:3000/audit
```

这个网页用于内部调试和复盘 `ai_audit_logs`，主要看：

- 最近有哪些 audit log
- 每条记录的 `status`、`action`、业务版本
- 命中了哪些脱敏统计
- 本次检索到了哪些 memory
- 某条记录的详情和原始 JSON
- `会话日志` 标签页会读取 `~/.openclaw/agents/xiaoyuzhou/sessions/`，展示小宇宙真实 session logs、未核验声明、需跟进和备注

页面本身不是单独的前端服务，而是由 `customer-api` 这个 Express 容器一起提供：

- 浏览器访问 `/audit`
- Express 返回静态 HTML / CSS / JS
- 页面里的 JS 再请求 `/api/audit-logs` 和 `/api/audit-logs/:id`
- `会话日志` 标签页会请求 `/api/session-logs`
- API 从 `customer-postgres` 里读取 `ai_audit_logs` 和关联 memory
- `create_customer` / `append_customer_memory` / `get_agent_customer_context` 成功执行后会自动写入 `ai_audit_logs`

因此这个网页依赖两个容器同时正常运行：

- `customer-api`
- `customer-postgres`

当前刷新方式：

- 打开页面时查询一次
- 点 `Refresh` 时查询一次
- 改筛选条件时查询一次
- 不是 WebSocket 推送，不是自动流式实时刷新

### Agent Customer Context

`POST /agent/customer-context` 是 Agent DB V1 的上下文入口。它会：

- 校验 `org_id` 和 `customer_id`
- 返回当前客户资料
- 有 `query_embedding` 时，语义检索当前客户 memory
- 没有 `query_embedding` 时，返回当前客户最近 memory
- 返回给 Agent 前会脱敏 profile 和 memory 中的手机号、邮箱
- 不调用外部 LLM
- 不做完整 Trust Layer 和 action guard

请求示例：

```bash
curl -X POST http://localhost:3000/agent/customer-context \
  -H "content-type: application/json" \
  -d '{
    "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
    "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
    "memory_limit": 8
  }'
```

如果已经有用户问题的 embedding，可以额外传入完整的 1536 维 `query_embedding` 和可选 `match_count`，接口会切换为语义检索。

响应示例：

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
      "org_id": "9c1c4f84-4b22-4b1d-96df-0c1d5f1f1111",
      "customer_id": "8b5c18af-6a80-4537-8c16-f29d2b4f2222",
      "kind": "note",
      "content": "客户提到下个月可能续费，但对价格敏感。",
      "metadata": {
        "source": "agent"
      },
      "created_at": "2026-04-29T03:30:00.000Z"
    }
  ],
  "retrieval": {
    "mode": "recent",
    "memory_limit": 8,
    "returned_count": 1
  }
}
```

### 运行 smoke test

```bash
cd /Users/shengliangqian/Documents/customer
npm install
npm run smoke
```

smoke test 会创建一个临时客户，追加一条 1536 维 embedding 的 memory，再调用搜索接口和 Agent context 接口验证租户隔离与向量检索。

### 错误结构

API 统一返回：

```json
{
  "error": {
    "code": "INVALID_ARGUMENT",
    "message": "name must be a non-empty string"
  }
}
```

当前实现的错误码包括：

- `INVALID_ARGUMENT`
- `CUSTOMER_NOT_FOUND`
- `EMBEDDING_DIMENSION_MISMATCH`
- `INTERNAL_ERROR`

## 检索函数

函数名：

```sql
search_customer_memories
```

参数：

```sql
p_org_id uuid
p_customer_id uuid
p_query_embedding vector(1536)
p_match_count int default 8
```

它会强制按：

```sql
where org_id = p_org_id
  and customer_id = p_customer_id
```

过滤，因此只检索指定客户的历史记录。

## MVP 调用流程

推荐流程：

```text
1. 业务层确定当前 org_id 和 customer_id
2. 把用户问题转成 embedding
3. 调 `/agent/customer-context` 读取客户资料和当前客户 memory
4. agent 基于 customer + memories 回复用户
5. OpenClaw / WeCom 发送回复
6. 把重要新信息写回 customer_memories
```

安全原则：

- V1 先不做完整 Trust Layer
- 不要把数据库连接串暴露给 agent
- 不要让 agent 自己决定或切换 `customer_id`
- 所有查询都必须带 `org_id` 和 `customer_id`
- 数据库层用联合外键保证 `customer_memories.org_id` 和 `customers.org_id` 一致
- 只读取当前客户，不做跨客户搜索
- 高风险动作、脱敏、token map、出站检查放到 V2 Trust Layer
- 后续接 MCP 时，把数据库访问封装在 MCP server 内

## 后续接 MCP

后续 MCP server 可以基于这套数据库暴露工具：

```text
get_customer_profile
append_customer_memory
search_customer_memory
get_agent_customer_context
update_customer_summary
```

OpenClaw agent 只调用 MCP 工具，不直接访问数据库。
