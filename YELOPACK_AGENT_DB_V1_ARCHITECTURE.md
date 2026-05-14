# Yelopack Agent DB V1 架构

## 0) V1 判断

原来的 Trust Layer V1 对第一版来说偏复杂。

主要复杂点：

- 需要额外的 Trust Service
- 需要额外的 Trust DB
- 需要 raw / sanitized / token map 三套消息存储
- 需要 inbound sanitizer、egress guard、action guard 多段链路
- 需要定义 token 还原、动作白名单、权限校验、审计策略

这些能力后面都值得做，但不适合作为第一个可运行版本的前置条件。

V1 先做更小闭环：

**先不做完整 Trust Layer，让 Agent 直接通过现有 Customer Context API / DB Adapter 读取客户上下文和写入 memory。**

---

## 1) V1 目标

- 先验证 Agent 能不能用客户数据库解决真实客服问题
- 先跑通客户识别、上下文读取、memory 写入
- 先只支持单客户上下文，不做跨客户搜索
- 保留最小隔离边界：所有读写必须同时带 `org_id` 和 `customer_id`
- 暂不做 raw/sanitized/token map，也不做独立 Trust DB

---

## 2) V1 总体架构图

```text
┌────────────────────┐
│ 企业微信 / 客户消息 │
└─────────┬──────────┘
          │
          ▼
┌────────────────────────────────┐
│ WeCom Plugin / Message Ingress │
│ - 接收客户消息                 │
│ - 识别 org_id / customer_id    │
│ - 附带会话/渠道元信息          │
└─────────┬──────────────────────┘
          │
          ▼
┌──────────────────────────────────┐
│ OpenClaw Gateway / Agent Runtime │
│ - 编排 XiaoYuzhou Agent          │
│ - 调用客户上下文工具             │
│ - 生成回复或动作建议             │
└─────────┬────────────────────────┘
          │
          │ get/search/append customer context
          ▼
┌──────────────────────────────────┐
│ Customer Context API / DB Adapter│
│ - get_customer                   │
│ - search_customer_memories       │
│ - append_customer_memory         │
│ - 强制 org_id + customer_id      │
└─────────┬────────────────────────┘
          │
          ▼
┌──────────────────────────┐
│ Customer Context DB      │
│ - customers              │
│ - customer_memories      │
│ - ai_audit_logs          │
└──────────────────────────┘
          ▲
          │
          │ reply / memory update
          │
┌─────────┴────────────────────────┐
│ OpenClaw Gateway / Agent Runtime │
└─────────┬────────────────────────┘
          │
          ▼
┌────────────────────┐
│ 企业微信出站回复    │
└────────────────────┘
```

---

## 3) V1 数据流

```text
1. 客户从企业微信发消息
2. WeCom Plugin 识别当前 org_id 和 customer_id
3. OpenClaw 调用 Agent
4. Agent 通过 Customer Context API / DB Adapter 读取客户资料
5. Agent 按需检索当前客户 memories
6. Agent 生成回复
7. OpenClaw / WeCom 发送回复
8. 对话里的重要信息追加写入 customer_memories
```

---

## 4) V1 Agent 可用工具

V1 不新增 Trust Layer 工具，直接复用现有客户上下文能力：

```text
get_customer_profile(org_id, customer_id)
search_customer_memories(org_id, customer_id, query_embedding, match_count)
append_customer_memory(org_id, customer_id, kind, content, metadata, embedding?)
```

约束：

- 工具内部必须强制校验 `org_id`
- 工具内部必须强制校验 `customer_id`
- 只允许读取当前会话绑定的单个客户
- Agent 不允许自己切换到其他 `customer_id`
- `append_customer_memory` 先 append-only，不做复杂更新

---

## 5) V1 暂不做的内容

以下内容移到 V2 或 Trust Layer 阶段：

- 独立 Yelopack Trust Service
- 独立 Yelopack Trust DB
- `trust_messages_raw`
- `trust_messages_sanitized`
- `trust_token_mappings`
- token map 还原机制
- inbound sanitizer
- egress guard
- action guard
- 高风险业务动作审批
- 完整 prompt/response 安全审计链路

---

## 6) V1 保留的最小安全原则

虽然 V1 不做完整 Trust Layer，但仍保留这些底线：

- 每次数据库读写都必须带 `org_id`
- 每次客户上下文读写都必须带 `customer_id`
- 只查当前客户，不做全库搜索
- 对外部渠道来的 `customer_id` 做服务端映射，不让 Agent 自由决定
- 不把数据库账号、连接串直接暴露给提示词
- 重要回复和关键事实写入 memory，方便后续复盘

---

## 7) V2 再补 Trust Layer

当 V1 跑通并证明 Agent 确实需要更强安全边界后，再把 Trust Layer 拆回来：

```text
V1:
WeCom -> Agent -> Customer Context API / DB Adapter -> Customer Context DB

V2:
WeCom -> Trust Service -> Agent -> Trust Service -> Business API / Customer Context DB
```

V2 再补：

- 脱敏
- token map
- 出站泄露检查
- action guard
- 高风险动作审计
- 更完整的 prompt/response 审计

---

## 8) 一句话原则

**V1 先让 Agent 真正用上客户数据库；Trust Layer 等业务闭环跑通后再做。**
