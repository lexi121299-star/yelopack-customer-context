# Audit Dashboard 说明

这份文档记录本次为 `ai_audit_logs` 做的轻量 dashboard，以及相关 API、页面、Docker 和数据说明。

## 做了什么

本次新增了一个内部复盘页面：

```text
http://localhost:3000/audit
```

这个页面用于查看 `ai_audit_logs` 表里的审计记录，方便快速判断：

- 哪些 agent / trust 相关动作发生过
- 每条记录是什么状态
- 对应哪个客户
- 使用了哪些 memory
- 是否发生脱敏
- 出错时错误信息是什么
- 原始 JSON 里完整记录长什么样

页面不是一个独立前端项目，而是由现有 `customer-api` Express 服务一起提供。

当前这些 API 成功执行后会自动写入 `ai_audit_logs`：

- `create_customer`
- `append_customer_memory`
- `get_agent_customer_context`

## 页面现在能看什么

列表页显示：

- 创建时间
- 状态
- 动作
- 客户名称
- 电话
- 地址
- 客户 ID
- 会话
- 版本
- 记忆数
- 脱敏
- 提示词 Hash
- 回复 Hash

详情页显示：

- 基本信息
- 客户信息
- 客户资料 JSON
- 检索到的记忆 ID
- 关联 memory 摘要
- 提示词 / 回复摘要
- 执行结果
- 脱敏摘要 JSON
- 原始 JSON

页面文案已经尽量改成中文，适合直接给内部调试和业务复盘使用。

## 支持的筛选

页面筛选区支持：

- 状态：成功 / 已拦截 / 错误
- 动作
- 客户：可按客户名称、电话、地址或 `profile` 文本搜索
- 组织 ID
- 客户 ID
- 会话 ID
- 开始时间
- 结束时间

其中“客户”是关键词搜索，会匹配 `customers.name` 和 `customers.profile`。

## 数据流

打开页面时，整体流程是：

```text
浏览器
  -> GET /audit
  -> customer-api 返回 HTML/CSS/JS
  -> 页面 JS 请求 /api/audit-logs
  -> customer-api 查询 Postgres
  -> 返回 JSON
  -> 页面渲染表格和详情
```

当前是“请求时查询最新数据”，不是 WebSocket 推送。

也就是说：

- 打开页面会查一次
- 点击“刷新”会查一次
- 修改筛选条件会查一次
- 数据库新插入记录后，页面需要刷新或重新筛选才会看到

## 新增接口

### 列表接口

```http
GET /api/audit-logs
```

支持 query 参数：

- `status`
- `action`
- `customer`
- `org_id`
- `customer_id`
- `session_id`
- `from`
- `to`
- `limit`
- `offset`

返回结构：

```json
{
  "items": [],
  "total": 0,
  "limit": 25,
  "offset": 0
}
```

### 详情接口

```http
GET /api/audit-logs/:id
```

返回结构：

```json
{
  "audit_log": {},
  "retrieved_memories": []
}
```

详情接口会根据 `retrieved_memory_ids` 关联查询 `customer_memories`，用于展示 memory 摘要。

## 涉及文件

后端：

- `src/http/app.js`
- `src/services/auditLogService.js`
- `src/repositories/auditLogRepository.js`
- `src/repositories/auditWriteRepository.js`
- `src/errors.js`

前端静态页面：

- `public/audit.html`
- `public/audit-dashboard.css`
- `public/audit-dashboard.js`

说明：数据库里的审计字段仍保留 `model`，但 dashboard 页面不直接展示底层模型名，统一显示业务版本 `yelopack_v1`。

## 自动写入审计日志

当前 V1 API 会在三个成功路径后写入审计：

- `POST /customers`：写入 `action=create_customer`
- `POST /customer-memories`：写入 `action=append_customer_memory`
- `POST /agent/customer-context`：写入 `action=get_agent_customer_context`

写入规则：

- `model` 固定为 `yelopack_v1`
- `status` 当前成功路径写 `success`
- `prompt_hash` / `response_hash` 当前为 `null`
- `redaction_summary` 记录脱敏摘要、检索模式、返回 memory 数量等
- `retrieved_memory_ids` 在读取 agent context 时记录本次检索到的 memory ID

错误路径审计暂未接入，后续可以单独补。

Docker：

- `Dockerfile`

文档：

- `README.md`
- `AUDIT_DASHBOARD_README.md`

## Docker 说明

这个项目启动后有两个容器：

- `customer-api`：Express 服务，负责 API 和 `/audit` 页面
- `customer-postgres`：Postgres 数据库

启动：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose up -d
```

如果改过代码、页面、CSS、JS 或 Dockerfile，需要重新 build：

```bash
cd /Users/shengliangqian/Documents/customer
docker-compose up -d --build
```

检查状态：

```bash
docker-compose ps
curl http://localhost:3000/health
```

访问页面：

```text
http://localhost:3000/audit
```

## 关于旧的 trust_chat 数据

之前 dashboard 里出现过 `trust_chat`，原因不是当前代码还在写这层，而是数据库里残留了一条旧测试审计记录。

已经执行过清理：

```sql
delete from ai_audit_logs where action = 'trust_chat';
```

当时清理后，`/api/audit-logs` 返回过空列表：

```json
{"items":[],"total":0,"limit":10,"offset":0}
```

这次清理只影响 `ai_audit_logs` 里的 `trust_chat` 旧记录，没有删除客户资料和 memory。后续 smoke test 或真实 API 调用会继续写入新的审计记录。

## 当前边界

当前版本是 MVP，不包含：

- 登录权限
- 自动实时推送
- 批量操作
- prompt / response 全文 diff
- 风险评分
- 图表统计

这些可以等 V2 Trust Layer 的字段和流程稳定后再补。
