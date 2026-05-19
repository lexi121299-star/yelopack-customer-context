# Audit Dashboard 说明

这份文档记录为审计复盘做的轻量 dashboard，以及相关 API、页面、Docker 和数据说明。

当前 dashboard 有两个中文标签页：

- `审计日志`：读取 Postgres 里的 `ai_audit_logs`
- `会话日志`：读取本机 OpenClaw 小宇宙 session logs

## 做了什么

本次新增了一个内部复盘页面：

```text
http://localhost:3000/audit
```

这个页面用于查看两类复盘数据，方便快速判断：

1. `ai_audit_logs` 表里的结构化审计记录
2. OpenClaw 小宇宙 session logs 里的真实对话和 agent 行为摘要

审计日志标签页主要看：

- 哪些 agent / trust 相关动作发生过
- 每条记录是什么状态
- 对应哪个客户
- 使用了哪些 memory
- 是否发生脱敏
- 出错时错误信息是什么
- 原始 JSON 里完整记录长什么样

会话日志标签页主要看：

- 小宇宙真实收到了什么用户消息
- 小宇宙实际回了什么
- 对应的 `session_id`、`chat_id`、`message_id`、`customer_id`
- 粗粒度场景和动作判断
- 是否出现转人工语义
- 使用过哪些工具
- 是否有未核验声明
- 是否需要继续跟进
- 是否存在编造风险、内部思考暴露、查询工具失败
- 回复依据、判断依据、转人工原因和下一步类型
- 人工复核状态、问题类型、复核备注、规则引用
- 备注：比如工具异常、未核验确认式表述、需要用户补信息、思考备注里出现不确定判断

页面不是一个独立前端项目，而是由现有 `customer-api` Express 服务一起提供。

当前这些 API 成功执行后会自动写入 `ai_audit_logs`：

- `create_customer`
- `append_customer_memory`
- `get_agent_customer_context`

## 审计日志标签页

`审计日志` 列表页显示：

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

`审计日志` 详情页显示：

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

## 会话日志标签页

`会话日志` 数据来自：

```text
~/.openclaw/agents/xiaoyuzhou/sessions/
```

默认读取普通 session 文件：

```text
<session_uuid>.jsonl
```

当前不会读取 `.trajectory.jsonl`，原因是 trajectory 文件通常包含很大的运行快照、系统上下文和调试元数据，直接放进 dashboard 容易过重。页面先聚焦“每轮用户消息 -> 助手回复”的复盘。

会话日志列表页显示：

- 时间
- 用户文本
- 助手文本
- 场景
- 动作
- 转人工
- 使用工具
- 未核验
- 需跟进
- 编造风险
- 内部思考
- 查询成功
- 规则状态
- 下一步
- 复核
- 客户 ID
- 聊天 ID
- 消息 ID
- 会话 ID
- 备注

会话日志详情页显示：

- 基本信息
- 回复依据：是否调用查询工具、查询是否成功、工具名、工具错误摘要、证据摘要
- 判断依据：场景 / 动作、判断依据、规则状态、风险标记
- 转人工与下一步：转人工、转人工原因、下一步类型、备注
- 人工复核：复核状态、问题类型、复核人、规则引用、workflow、复核备注
- 用户文本全文
- 助手文本全文
- 原始 JSON

### 会话日志字段说明

| 字段 | 含义 |
| --- | --- |
| `session_id` | OpenClaw session 文件里的 session UUID |
| `chat_id` | 从 `openclaw.runtime-context` 提取，常见格式如 `wecom:ShengLiangQian` |
| `customer_id` | 从 runtime metadata 或文本里的 `customerCompanyId` / `customer_id` 等模式推断 |
| `message_id` | 外部消息 ID，优先取 runtime metadata 的 `message_id` |
| `timestamp` | 当前用户消息的时间 |
| `user_text` | 用户消息文本 |
| `assistant_text` | 助手回复文本，已去掉 `[[reply_to_current]]` 等路由指令 |
| `scene` | 基于关键词推断的中文场景，如 `隐私与脱敏`、`客户创建`、`单据/合同查询` |
| `scene_id` | 场景的稳定 ID，方便后续统计和升级成显式上报 |
| `action` | 基于场景和文本推断的动作，如 `privacy_redaction`、`create_customer`、`query_business_record` |
| `action_id` | 动作的稳定 ID，目前与 `action` 一致 |
| `handoff` | 是否命中转人工、人工客服、人工接管等语义 |
| `handoff_reason` | 命中转人工时生成的中文原因摘要 |
| `used_tools` | 本轮出现过的 tool result 名称 |
| `has_unverified_claim` | 助手回复里出现“已查 / 已确认 / 成功”等确认式表述，但本轮没有工具支撑时标记为 true |
| `needs_followup` | 回复里出现“还缺 / 请提供 / 需要确认 / 下一步”等需要用户继续动作的语义 |
| `next_step_type` | 当前下一步类型，如 `handoff`、`wait_user_info`、`retry_or_fix_tool`、`verify_with_tool`、`done`、`none` |
| `query_tool_called` | 本轮是否调用过查询类工具 |
| `query_tool_success` | 查询类工具是否成功；未调用查询类工具时为 `null` |
| `tool_error_summary` | 工具失败时提取的错误摘要 |
| `evidence_summary` | dashboard 生成的回复依据摘要 |
| `decision_basis` | dashboard 生成的场景、动作和风险判断依据 |
| `exposed_internal_reasoning` | 助手回复或 thinking note 中是否出现内部思考 / 不确定判断暴露风险 |
| `fabrication_risk` | 无工具支撑却出现确认式回复时标记为 true |
| `rule_compliance_status` | 当前规则状态，取值如 `ok`、`needs_review`、`tool_error` |
| `review_status` | 人工复核状态，取值如 `unreviewed`、`false_positive`、`confirmed_issue`、`needs_followup` |
| `reviewer` | 复核人 |
| `issue_type` | 人工选择的问题类型，如 `fabrication_risk`、`tool_error`、`handoff_issue` |
| `review_note` | 人工复核备注 |
| `rule_refs` | 规则引用列表，用来反查哪条规则相关 |
| `workflow_ref` | workflow 引用，用来反查哪条流程相关 |
| `remark` | dashboard 生成的中文审计备注，用来提示可能值得复核的地方 |

备注不是人工填写字段，而是从 session log 推断生成。例如：

- 工具返回错误或不可用，需要复核。
- 回答里有未使用工具支撑的确认式表述，建议核验。
- 本轮在等用户补充信息或确认下一步。
- 本轮触发人工接管相关语义。
- 思考备注显示有不确定或假设性判断。

## 支持的筛选

### 审计日志筛选

`审计日志` 筛选区支持：

- 状态：成功 / 已拦截 / 错误
- 动作
- 客户：可按客户名称、电话、地址或 `profile` 文本搜索
- 组织 ID
- 客户 ID
- 会话 ID
- 开始时间
- 结束时间

其中“客户”是关键词搜索，会匹配 `customers.name` 和 `customers.profile`。

### 会话日志筛选

`会话日志` 筛选区支持：

- 关键词：匹配会话 ID、聊天 ID、客户 ID、消息 ID、用户文本、助手文本、场景、动作、备注、工具名
- 会话 ID
- 聊天 ID
- 客户 ID
- 未核验声明：全部 / 有 / 无
- 需要跟进：全部 / 需要 / 不需要
- 编造风险：全部 / 有 / 无
- 内部思考：全部 / 有 / 无
- 查询成功：全部 / 成功 / 失败
- 转人工原因
- 开始时间
- 结束时间

## 数据流

打开 `审计日志` 时，整体流程是：

```text
浏览器
  -> GET /audit
  -> customer-api 返回 HTML/CSS/JS
  -> 页面 JS 请求 /api/audit-logs
  -> customer-api 查询 Postgres
  -> 返回 JSON
  -> 页面渲染表格和详情
```

打开 `会话日志` 时，整体流程是：

```text
浏览器
  -> GET /audit?tab=session-logs
  -> customer-api 返回同一个 HTML/CSS/JS
  -> 页面 JS 请求 /api/session-logs
  -> customer-api 读取 ~/.openclaw/agents/xiaoyuzhou/sessions/*.jsonl
  -> 解析每轮用户消息、runtime metadata、工具结果、助手回复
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

### 审计日志列表接口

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

### 审计日志详情接口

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

### 会话日志列表接口

```http
GET /api/session-logs
```

支持 query 参数：

- `q`
- `session_id`
- `chat_id`
- `customer_id`
- `has_unverified_claim`
- `needs_followup`
- `fabrication_risk`
- `exposed_internal_reasoning`
- `query_tool_success`
- `handoff_reason`
- `from`
- `to`
- `limit`
- `offset`

返回结构：

```json
{
  "items": [
    {
      "entry_id": "session_id:message_id",
      "session_id": "9b2265c2-3cb2-403b-9f52-29a979c20c64",
      "chat_id": "wecom:ShengLiangQian",
      "customer_id": null,
      "message_id": "fb8b4ba5a15d3e25d80ddfaafe32fc9d",
      "timestamp": "2026-05-14T08:43:22.422Z",
      "user_text": "帮我创建客户，手机号 [[PII_PHONE_1]]，邮箱 [[PII_EMAIL_1]]。",
      "assistant_text": "可以，我先帮你收集创建所需字段...",
      "scene": "隐私与脱敏",
      "scene_id": "privacy_redaction",
      "action": "privacy_redaction",
      "action_id": "privacy_redaction",
      "handoff": false,
      "handoff_reason": "",
      "used_tools": [],
      "has_unverified_claim": false,
      "needs_followup": true,
      "next_step_type": "wait_user_info",
      "query_tool_called": false,
      "query_tool_success": null,
      "tool_error_summary": "",
      "evidence_summary": "未发现外部查询工具调用。",
      "decision_basis": "场景由关键词规则推断为“隐私与脱敏”。 动作推断为“privacy_redaction”。",
      "exposed_internal_reasoning": false,
      "fabrication_risk": false,
      "rule_compliance_status": "ok",
      "review_status": "unreviewed",
      "reviewer": null,
      "issue_type": null,
      "review_note": "",
      "review_updated_at": null,
      "remark": "本轮在等用户补充信息或确认下一步。"
    }
  ],
  "total": 575,
  "limit": 25,
  "offset": 0,
  "source_dir": "/Users/shengliangqian/.openclaw/agents/xiaoyuzhou/sessions",
  "source_file_count": 161
}
```

### 会话复核读取接口

```http
GET /api/session-log-reviews?session_id=...&message_id=...
```

返回结构：

```json
{
  "review": {
    "session_id": "9b2265c2-3cb2-403b-9f52-29a979c20c64",
    "message_id": "fb8b4ba5a15d3e25d80ddfaafe32fc9d",
    "review_status": "confirmed_issue",
    "reviewer": "Alice",
    "review_note": "工具失败后仍给了确认结论。",
    "issue_type": "tool_error",
    "rule_refs": ["no-fabrication"],
    "workflow_ref": "contract-query-v1"
  }
}
```

如果还没有复核记录，`review` 为 `null`。

### 会话复核保存接口

```http
PUT /api/session-log-reviews
```

保存时会把当前 session turn 的关键字段和人工复核字段一起写入 `ai_session_reviews`。如果同一个 `session_id + message_id` 已存在，会更新原记录。

常用复核字段：

- `review_status`：`unreviewed` / `false_positive` / `confirmed_issue` / `needs_followup`
- `issue_type`：`fabrication_risk` / `exposed_internal_reasoning` / `tool_error` / `handoff_issue` / `rule_violation` / `other`
- `reviewer`
- `review_note`
- `rule_refs`
- `workflow_ref`

日志目录可用环境变量覆盖：

```bash
OPENCLAW_SESSION_LOGS_DIR=/path/to/sessions npm start
```

当前 `docker-compose.yml` 已经把宿主机 sessions 目录只读挂载到容器内：

```yaml
environment:
  OPENCLAW_SESSION_LOGS_DIR: /openclaw-sessions
volumes:
  - ${HOME}/.openclaw/agents/xiaoyuzhou/sessions:/openclaw-sessions:ro
```

所以用 `docker-compose` 启动时，容器里的 `/api/session-logs` 会读取 `/openclaw-sessions`，也就是宿主机的 `~/.openclaw/agents/xiaoyuzhou/sessions/`。

## 涉及文件

后端：

- `src/http/app.js`
- `src/services/auditLogService.js`
- `src/services/sessionLogService.js`
- `src/services/sessionReviewService.js`
- `src/repositories/auditLogRepository.js`
- `src/repositories/auditWriteRepository.js`
- `src/repositories/sessionReviewRepository.js`
- `src/config.js`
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

测试：

- `test/sessionLogService.test.js`
- `test/sessionReviewService.test.js`

数据库：

- `docker/postgres/init.sql`
- `docker/postgres/migrations/003_ai_session_reviews.sql`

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
http://localhost:3000/audit?tab=session-logs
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
- 复核统计报表
- 批量复核
- trajectory 级别全量运行追踪展示

这些可以等 V2 Trust Layer 的字段和流程稳定后再补。
