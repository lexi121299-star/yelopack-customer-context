1) 总体架构图,
┌────────────────────┐
│ 企业微信 / 客户消息 │
└─────────┬──────────┘
          │
          ▼
┌──────────────────────────────┐
│ WeCom Plugin / Message Ingress │
│ - 接收客户原文                 │
│ - 附带会话/渠道元信息          │
└─────────┬────────────────────┘
          │ raw message
          ▼
┌──────────────────────────────────────────┐
│ Yelopack Trust Service                   │
│                                          │
│ 1. Inbound Sanitizer                     │
│    - 脱敏 / 占位符替换                   │
│    - 生成 sanitized_text                 │
│    - 保存 raw / sanitized / token map    │
│                                          │
│ 2. Safe Context Builder                  │
│    - 生成给 agent 的最小安全上下文       │
└─────────┬────────────────────────────────┘
          │ sanitized context only
          ▼
┌──────────────────────────────┐
│ OpenClaw Gateway / Agent Runtime │
│ - 编排 agent                  │
│ - 只给 agent 脱敏内容         │
│ - 不直接暴露原文和敏感字段    │
└─────────┬────────────────────┘
          │
          ▼
┌──────────────────────────────┐
│ XiaoYuzhou Agent             │
│ - 理解问题                   │
│ - 回复草稿                   │
│ - 判断是否转人工             │
│ - 生成 action draft          │
└──────┬───────────────┬───────┘
       │               │
       │ reply draft   │ action draft
       │               │
       ▼               ▼
┌──────────────────────────────────────────┐
│ Yelopack Trust Service                   │
│                                          │
│ 3. Egress Guard                          │
│    - 回复泄露检查                        │
│    - 占位符白名单还原                    │
│                                          │
│ 4. Action Guard                          │
│    - intent 白名单                       │
│    - 参数校验                            │
│    - 权限/风险校验                       │
│    - 审计日志                            │
[15:45]Monday, May 11, 2026 at 15:45
└──────┬───────────────────────────┬───────┘
       │                           │
       │ safe reply                │ approved action
       ▼                           ▼
┌────────────────────┐     ┌──────────────────────────┐
│ 企业微信出站回复    │     │ 业务 API / Gateway Adapter│
└────────────────────┘     │ - addSaleOrder           │
                           │ - addSaleCustomerOrder   │
                           └──────────┬───────────────┘
                                      │
                                      ▼
                             ┌──────────────────┐
                             │ 业务系统 / ERP / CRM │
                             └──────────────────┘

---

2) 数据存储图,
                 ┌──────────────────────────┐
                 │ Yelopack Trust DB        │
                 ├──────────────────────────┤
                 │ trust_messages_raw       │
                 │ trust_messages_sanitized │
                 │ trust_token_mappings     │
                 │ trust_action_audit_logs  │
                 └──────────────────────────┘

                 ┌──────────────────────────┐
                 │ Customer Context DB      │
                 ├──────────────────────────┤
                 │ customers                │
                 │ customer_memories        │
                 │ customer_summaries*      │
                 │ audit_logs*              │
                 └──────────────────────────┘


---

3) 时序图,
客户
  │
  │ 1. 发企业微信原文
  ▼
WeCom Plugin
  │
  │ 2. raw message
  ▼
Trust Service
  │
  │ 3. 脱敏 + 存 raw/sanitized/token_map
  │ 4. 返回 sanitized context
  ▼
OpenClaw Agent
  │
  │ 5. 理解问题 / 判断是否转人工
  │ 6. 产出 reply_draft / action_draft
  ▼
Trust Service
  │
  │ 7a. reply_draft -> 泄露检查 / 占位符还原
  │ 7b. action_draft -> 校验 / 审计 / 放行
  ▼
业务 API / WeCom Outbound
  │
  │ 8. 执行业务动作 或 发送安全回复
  ▼
客户


---

4) 职责边界图,
Agent 负责：
- 理解
- 追问
- 解释
- 转人工判断
- 回复草稿
- 动作草稿

Trust 负责：
- 脱敏
- token 管理
- 原文受控存储
- 高风险动作校验
- 审计
- 出站泄露检查

业务系统负责：
- 真实订单/客户/售后操作

