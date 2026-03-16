开放商业协议 (OCP) 设计文档：作为 UCP、ACP 与计算机自动化购物的语义层

1. 执行摘要 (Executive Summary)

本报告提议建立一种“开放商业协议” (OCP)，其定义为一种语义优先、传输无关的架构层。OCP 的设计核心在于通过统一的语义模型，弥合协议原生商业 (UCP)、代理机结账商业 (ACP) 以及直接计算机自动化购物（Computer-Use Shopping）之间的差异。

OCP 旨在将复杂的商业交互解构为三个逻辑层级：

* 发现层 (Discovery layer)：负责处理实体发现、服务寻址以及如何可靠地引用报价和商品。
* 意图层 (Intention layer)：捕获买方意图与对手方意图（如商家施加的限制或合规要求）。该层直接映射 UCP 的结账生命周期模型与 ACP 的“权威购物车状态”及“干预能力”。
* 交易层 (Deal layer)：处理支付之外的交易凭证、约束性承诺、订单创建、履行承诺以及多方结算后的演进逻辑。

OCP 不预设传输协议或性能指标，可作为语义插件嵌入 REST、事件流或 AI 代理的工具调用链中。


--------------------------------------------------------------------------------


2. UCP 与 ACP 语义的源头合成分析 (Source-based Synthesis of UCP and ACP Semantics)

2.1 UCP 作为基于能力的商业语义系统

UCP 的核心逻辑在于：业务方通过公开的配置文件发布可发现的能力。

* 业务配置文件发现：在 .well-known/ucp 处发布 JSON 格式的 Business Profile，声明身份与服务。
* 服务与能力广告：配置文件包含具名的、带版本的“能力 (Capabilities)”（如 checkout, order），并引用其相应的架构 (Schema)。
* 结账状态机（六种显式状态）：UCP 定义了严谨的生命周期，包括 incomplete（不完整）、requires_escalation（需要升级）、ready_for_complete（准备就绪）、complete_in_progress（正在完成）、completed（已完成）和 canceled（已取消）。
* 升级与合规语义：通过 requires_escalation 明确 API 无法自动处理的路径，并强制提供 continue_url。同时，结账响应必须包含用于法律合规的 links（如隐私政策/TOS）。
* 交易事实与时间性：交易通过“履行期望 (Expectations)”与“调整日志 (Adjustments)”动态演进。默认为结账提供 6 小时的生存时间 (TTL)。

2.2 ACP 作为代理结账的“权威购物车 + 委托支付”语义

ACP 侧重于为代理（如 ChatGPT）提供即时结账能力。

* 权威购物车状态：商家维持“事实真相”，负责税费计算、风险评估并返回权威状态，代理仅作为交互中介。
* 干预能力 (Intervention Capabilities)：显式建模 3DS、生物识别验证或重定向，将其视为协商过程中的必要步骤。
* 委托支付 (Delegated Payment)：定义受限支付凭证，包含 maxCharge（最大金额）和过期时间，确保代理在受控范围内操作。
* 意图追踪：在取消时通过 intent_trace 解释放弃原因。


--------------------------------------------------------------------------------


3. OCP 的语义架构 (Semantic Architecture of OCP)

OCP 并非要取代现有协议，而是提供一个能够投影到 UCP 配置文件或 ACP 状态机之上的统一语义模型。它将“计算机自动化购物”显式化为一种显式升级模式 (Explicit Escalation Mode)。在这种模式下，UI 操作不再是 API 的失败补救，而是被建模为一种需要人类参与或交互式干预的语义状态。


--------------------------------------------------------------------------------


4. 发现层语义 (Discovery Layer Semantics)

发现层通过定义可寻址性和身份，确立交易的起点。

核心对象	语义定义
CommerceEntity	商业主体（商家、市场、支付促进者）。
Service	实体暴露的操作集合（如结账、订单服务）。
Capability	命名的语义合约（如 ocp.checkout），包含版本、Schema 引用及配置。
Offer / ItemReference	对 SKU 或变体的稳定引用，支持独立解析与重新定价。

发现层不变性准则：

1. 归属准则：每个服务必须归属于一个 CommerceEntity 身份。
2. 可校验准则：能力声明必须带版本，且其 Schema 引用（如 schema_ref）必须是机器可校验的。
3. 连接语义：代理必须能够将搜索结果中的标识符解析为规范的 Offer 引用。


--------------------------------------------------------------------------------


5. 意图层语义 (Intention Layer Semantics)

意图层关注购买计划在约束下的演进过程。

* Intent (意图)：买方的目标状态，包含报价选择、数量、约束（如预算、ArrivalWindow 的 latestDelivery）和偏好。
* CounterpartyIntent (对手方意图)：商家或政策要求的交互。例如 requires_signin（需要登录）或 干预能力 (Intervention Capabilities)（如 3DS 验证）。
* 法律与政策链接 (Legal/Policy Links)：作为合规性要求，结账过程中必须显式包含并展示隐私政策和 TOS 链接。
* NegotiationState (协商状态)：映射 UCP 的六种状态，允许通过 messages 解释为何处于 incomplete 或 requires_escalation 状态。
* IntentTrace (意图追踪)：记录意图版本（IntentRevision）及放弃/更改的原因元数据。


--------------------------------------------------------------------------------


6. 交易层语义 (Deal Layer Semantics)

交易层负责在达成一致后建立约束性事实。

* DealCommitment (交易承诺)：绑定的协议内容，包括价格、税基及政策确认。
* Credential (凭证)：统一 UCP 的身份绑定与 ACP 的受限支付。代理人 (Agent) 在此层级获得委托人 (Principal) 的授权，使用具有金额/期限约束的凭证。
* Order (订单)：交易的具象化记录，包含履行期望 (Expectations) 和事件日志 (Fulfillment Events)。
* 事件账本与完整性：OCP 泛化了 UCP 使用的 RFC 7797 脱钩 JWT 签名 (Detached JWT)，以确保账本事件的真实性与非抵赖性。

交易层不变性准则：

* 可逆性与原子性：Deal 必须能表示为可部分履行或部分撤销（退款、拒付）的承诺集合。
* 多方兼容性：必须支持跨多个子交易 (SubDeals) 的复杂交易图。


--------------------------------------------------------------------------------


7. UCP 和 ACP 到 OCP 层的映射 (Mapping UCP and ACP to OCP Layers)

映射叙述： OCP 将 UCP 的能力发现、ACP 的权威购物车以及两者共同的升级逻辑整合。特别是在身份关联上，OCP 明确了从“授权行动（意图层）”向“代领信用/凭证（交易层）”的边界转换。

特性 / 语义关注点	UCP	ACP	OCP 层位置
服务发现配置	✅ /.well-known/ucp	未明确	发现层
能力广告与 Schema 引用	✅ capabilities 列表	✅ capabilities 对象	发现层
结账会话操作	✅ Create/Update...	✅ Create/Update...	意图层 → 交易层边界
显式状态机语义	✅ 6 种状态 + 消息	部分（验证 + 干预）	意图层
交互式干预 (Interventions)	✅ requires_escalation	✅ 3DS / 重定向等	意图层 (升级子模式)
法律/政策链接披露	✅ links 字段 (强制)	未明确	意图层 (要求) / 交易层 (确认)
受限支付凭证	未明确	✅ 委托支付 (金额/有效期)	交易层
事件完整性校验	✅ 脱钩 JWT (RFC 7797)	部分 (签名头)	交易层 (账本完整性)


--------------------------------------------------------------------------------


8. 覆盖范围与缺口分析 (Coverage and Gap Analysis)

8.1 现有覆盖优势

* 状态协商：UCP 的 incomplete → requires_escalation 链路为 OCP 提供了稳健的协商基础。
* 交易演进：UCP 的订单履行与调整日志完美解决了“支付后事实”的建模。
* 支付委托：ACP 的受限凭证（Delegated Payment）为代理代购提供了安全的责任边界。

8.2 OCP 需增加的缺口分析

* 交易图 (Deal Graph) 与多方原子性：针对市场多商家结算，OCP 引入 Deal Graph 模型。一个 Deal 可包含多个 SubDeal (子交易)，每个子交易拥有独立的提交/回滚规则，以实现跨对手方的原子性。
* 意图演进作为一等对象：需要显式记录 IntentRevisions，包括因库存、价格波动导致的变更原因。
* 交互式干预的标准化证明：将 InteractiveStepRequired 建模为对手方意图，明确干预的主体（用户 vs 代理）以及干预后产生的证据（如验证令牌）。


--------------------------------------------------------------------------------


9. OCP 语义模型与示例流程 (OCP Semantic Models and Example Flows)

9.1 实体关系模型 (ER Model)

* PARTY (参与方) ||--o{ SERVICE (服务) : 暴露 (exposes)
* SERVICE (服务) ||--o{ CAPABILITY (能力) : 声明 (declares)
* CAPABILITY (能力) ||--o{ SCHEMA_REF (架构引用) : 使用 (uses)
* OFFER (报价) ||--o{ OFFER_TERM (报价条款) : 拥有 (has)
* INTENT (意图) }o--|| PARTY (委托人/Principal) : 发起
* INTENT (意图) }o--|| PARTY (代理人/Agent) : 执行
* DEAL (交易) ||--|| INTENT (意图) : 提交 (commits)
* DEAL (交易) ||--o{ DEAL_EVENT (交易事件) : 记录 (logs)
* ORDER (订单) ||--|| DEAL (交易) : 具象化 (materializes)

9.2 分层语义消息信封

采用 JSON-LD 结构，所有消息共享以下字段：

* @type: 语义动作类型（如 PurchaseIntent, Deal）。
* actor: 动作执行主体。
* subject: 受影响的对象（意图/订单）。
* evidence: 包含数字签名（RFC 7797）或外部凭证的引用。
* validity: 时间限制（TTL/过期）。

9.3 JSON-LD 代码片段说明

发现层片段 (Discovery Layer)： 声明商家的身份、端点及受 Schema 保护的能力。

{
  "@type": "ocp:CommerceEntityProfile",
  "name": "Example Merchant",
  "wellKnown": "https://merchant.example/.well-known/ocp",
  "service": [
    {
      "@type": "ocp:Service",
      "name": "checkout",
      "capability": [
        { 
          "@type": "ocp:Capability", 
          "name": "ocp.checkout", 
          "version": "2026-03-01",
          "schema": "https://merchant.example/schemas/checkout.jsonld"
        }
      ]
    }
  ]
}


意图层片段 (Intention Layer)： 包含预算约束、送达窗口要求及对手方要求的 3DS 干预。

{
  "@type": "ocp:PurchaseIntent",
  "principal": { "@type": "ocp:Party", "ocp:partyId": "buyer:123" },
  "constraints": [
    { "@type": "ocp:BudgetConstraint", "ocp:maxTotal": 12000, "ocp:currency": "USD" },
    { "@type": "ocp:ArrivalWindow", "ocp:latestDelivery": "2026-03-20T00:00:00Z" }
  ],
  "requires": [
    { "@type": "ocp:CounterpartyRequirement", "ocp:kind": "step_up_auth", "ocp:mechanism": "3ds" }
  ],
  "revision": { "ocp:reason": "Merchant requested 3DS step-up", "ocp:revisionId": "rev-3" }
}


交易层片段 (Deal Layer)： 记录包含受限凭证和多阶段事件日志的交易。

{
  "@type": "ocp:Deal",
  "ocp:dealId": "deal-789",
  "credential": [
    { 
      "@type": "ocp:DelegatedPaymentCredential", 
      "ocp:maxCharge": 15342, 
      "ocp:currency": "USD",
      "ocp:expiresAt": "2026-03-10T18:10:00Z" 
    }
  ],
  "event": [
    { "@type": "ocp:DealEvent", "ocp:type": "order_created", "occurredAt": "2026-03-10T18:02:00Z" },
    { "@type": "ocp:DealEvent", "ocp:type": "refund_issued", "occurredAt": "2026-03-15T12:00:00Z" }
  ]
}


9.4 典型流程序列说明

1. 原生协议结账流程：代理解析 Business Profile，提交 Intent 快照。商家返回权威状态（可能为 complete_in_progress）。代理附加受限支付凭证完成 Deal。
2. 升级路径（Escalation Path）：当商家返回 requires_escalation 时，必须附带 continue_url 和显式的 messages。代理根据 messages 向用户解释为何需要人工干预（如：必须接受新的 TOS），用户通过浏览器完成操作后，代理重新获取已就绪的结账状态。
3. 交易演进与对账：商家持续向 OrderLedger 追加履行事件。代理根据签名的事件日志自动更新用户的订单视图并执行财务对账。


--------------------------------------------------------------------------------


10. 结论与参考文献 (Conclusion and References)

OCP 通过整合 UCP 的发现/后期模型与 ACP 的代理委托逻辑，为计算机自动化购物提供了坚实的语义底座。统一语义层的可行性已在状态机映射与凭证模型中得到验证。

参考文献：

* UCP Specification: https://ucp.dev/specification/
* UCP Checkout Capability: https://ucp.dev/specification/checkout/
* UCP Order Capability: https://ucp.dev/specification/order/
* OpenAI Commerce Key Concepts: https://developers.openai.com/commerce/guides/key-concepts/
* ACP Spec Repository: https://github.com/agentic-commerce-protocol/agentic-commerce-protocol
