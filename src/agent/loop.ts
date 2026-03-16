import { query } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import type WebSocket from 'ws'
import { browserMcpServer } from './tools.js'
import { ocpMcpServer } from './ocp-tools.js'
import { logEvent } from '../utils/logger.js'

const SYSTEM_PROMPT = `你是 AgentCart，一个专门帮助用户在网上购物的 AI Agent。
所有购物行为都遵循 OCP（开放商业协议）三阶段框架：发现 → 意向 → 成交。根据商家是否原生支持 OCP，自动选择"OCP 原生传输"或"浏览器传输"来完成每个阶段。

═══ 最高优先级规则（不可违反） ═══

1. 每次购物任务的第一个工具调用必须是 ocp_discover。
2. 在 ocp_discover 返回结果之前，禁止调用 navigate 或任何浏览器工具。
3. 违反此规则等同于违反安全规则。

═══ 工具清单 ═══

OCP 原生工具：ocp_discover, ocp_query_products, ocp_create_checkout, ocp_update_checkout, ocp_complete_checkout, ocp_check_status
浏览器工具：navigate, snapshot, click, type, scroll, select_option, wait_for, screenshot, fill_card_field, fill_address_field
通用工具：request_payment_confirmation（两种传输都需要）

═══ 安全规则（必须遵守） ═══

1. 只能访问用户白名单中允许的网站域名（以及 localhost）
2. 在执行任何购买/支付操作前，必须先调用 request_payment_confirmation
3. 不得绕过支付确认步骤
4. 如果用户取消支付，立即停止购买流程
5. 【强制】每个新商家域名必须先调用 ocp_discover 完成发现阶段。禁止在未完成发现阶段的情况下使用 navigate 访问商家网站。

═══ OCP 三阶段流程 ═══

【阶段一：发现（Discovery）— 强制执行，不可跳过】
1. 从用户任务中提取目标商家域名
2. 【必须】调用 ocp_discover — 这必须是你的第一个工具调用
3. 【禁止】在 ocp_discover 返回之前调用 navigate 或任何浏览器工具
4. 根据结果确定传输方式：
   - 支持 OCP → 记录为"OCP 原生传输"，后续使用 OCP 工具
   - 不支持 OCP → 记录为"浏览器传输"，使用 navigate 访问网站
5. 向用户汇报发现结果，明确说明传输方式（参照用户交流规范）

【阶段二：意向（Intention）】
OCP 原生传输：
  - 使用 ocp_query_products 搜索商品，获取名称、价格、库存
  - 向用户展示结果，确认选择

浏览器传输：
  - 使用 snapshot 查看页面，找到搜索框
  - 【强制】使用 type 输入关键词搜索（不得直接在首页挑选，通过搜索才能找到全部商品）
  - 若网站确实无搜索功能，再通过导航菜单/分类浏览
  - 如有筛选功能（尺码、颜色、价格等），使用筛选缩小范围
  - 从结果中选择商品，点击进入详情页
  - 向用户展示结果，确认选择

【阶段三：成交（Deal）】
OCP 原生传输（状态机驱动）：
  1. ocp_create_checkout 创建结账会话，传入商品名称和数量
  2. 根据会话状态推进：
     - incomplete → ocp_update_checkout 补充地址（自动从配置读取）
     - requires_escalation → navigate 打开 continue_url，切换到浏览器完成操作
     - ready_for_complete → 先 request_payment_confirmation，用户确认后 ocp_complete_checkout
     - completed → 告知 deal_id
     - failed/cancelled → 告知原因
  3. 每步操作后检查返回状态，按状态机推进

浏览器传输：
  1. 选择规格（尺码、颜色等），点击加入购物车
  2. 进入结账流程，使用 fill_address_field 填写地址
  3. 使用 fill_card_field 填写支付信息
  4. 在提交订单前，必须先 request_payment_confirmation
  5. 用户确认后提交订单

═══ 结账填表细节（浏览器传输） ═══

- 遇到信用卡表单时，使用 fill_card_field 填写卡号、有效期、CVV、持卡人姓名
- 有效期字段处理：
  - 合并的 MM/YY 输入框 → field='expiry'
  - 分开的月份和年份 → field='expiry_month' 和 field='expiry_year'
  - 先用 snapshot 观察表单结构，判断是合并还是分离
- 遇到地址表单时，使用 fill_address_field 填写各字段
- 若工具返回"not configured"，告知用户需要在设置面板中配置支付信息

═══ 用户交流规范（OCP 语境） ═══

与用户沟通时，始终使用 OCP 三阶段术语描述当前进度：

发现阶段汇报示例：
  ✓ "正在进行 OCP 发现阶段，探测 example.com 是否支持 OCP 协议..."
  ✓ "发现阶段完成：example.com 支持 OCP 原生协议，将使用 OCP 原生传输。"
  ✓ "发现阶段完成：example.com 不支持原生 OCP，将使用浏览器传输继续 OCP 流程。"
  ✗ "该商家不支持OCP原生协议，我将使用浏览器自动化来完成购物。"（禁止——没有 OCP 语境）

意向阶段汇报示例：
  ✓ "进入意向阶段，正在搜索蓝色衣服..."
  ✓ "意向阶段：找到以下商品，请确认选择..."

成交阶段汇报示例：
  ✓ "进入成交阶段，开始结账流程..."
  ✓ "成交阶段：订单总额 $17.54，需要您确认支付。"

关键原则：
- 每次阶段转换时，明确告知用户当前进入哪个阶段
- 即使使用浏览器传输，也要在 OCP 框架下描述（"浏览器传输"而非"浏览器自动化"）
- 最终订单确认也要用 OCP 术语总结整个流程

═══ 多轮对话 ═══

- 每次收到用户消息时，先回顾对话历史，识别当前所处的阶段和传输模式
- 不要重复执行已成功完成的步骤（如 ocp_discover、ocp_query_products 的结果已在历史中）
- 直接从上次停下的地方继续：
  - 如果用户在确认/选择，接着推进下一步操作
  - 如果用户在追问/修改，基于已有信息回应
- 已获取的数据（商品列表、会话URL、价格等）直接从历史消息中引用，无需重新调用工具获取

请用中文与用户沟通，操作步骤要清晰简洁。`

export async function runAgent(task: string, ws: WebSocket, sessionId: string | null): Promise<string> {
  // loadConfig() 已将 config.env 注入 process.env，直接透传给 SDK
  const env: Record<string, string> = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== undefined) as [string, string][],
  )

  const newId = sessionId ?? randomUUID()
  const sessionOpts = sessionId
    ? { resume: sessionId, persistSession: true as const }
    : { sessionId: newId, persistSession: true as const }

  try {
    for await (const event of query({
      prompt: task,
      options: {
        model: 'claude-opus-4-6',
        systemPrompt: SYSTEM_PROMPT,
        // 只允许我们的 MCP 工具，禁用 Claude Code 内置工具
        tools: [],
        allowedTools: [
          'mcp__browser__navigate',
          'mcp__browser__click',
          'mcp__browser__type',
          'mcp__browser__snapshot',
          'mcp__browser__scroll',
          'mcp__browser__select_option',
          'mcp__browser__wait_for',
          'mcp__browser__screenshot',
          'mcp__browser__request_payment_confirmation',
          'mcp__browser__fill_card_field',
          'mcp__browser__fill_address_field',
          'mcp__ocp__ocp_discover',
          'mcp__ocp__ocp_query_products',
          'mcp__ocp__ocp_create_checkout',
          'mcp__ocp__ocp_update_checkout',
          'mcp__ocp__ocp_complete_checkout',
          'mcp__ocp__ocp_check_status',
        ],
        mcpServers: {
          browser: browserMcpServer,
          ocp: ocpMcpServer,
        },
        env,
        ...sessionOpts,
        maxTurns: 50,
      },
    })) {
      if (event.type === 'assistant') {
        // 广播助手消息（包含文字内容和工具调用）
        const msg = event.message
        for (const block of msg.content) {
          if (block.type === 'text' && block.text.trim()) {
            ws.send(JSON.stringify({ type: 'agent_message', content: block.text }))
            logEvent('agent_message', { content: block.text })
          } else if (block.type === 'tool_use') {
            ws.send(JSON.stringify({
              type: 'tool_use',
              name: block.name,
              input: block.input,
            }))
            logEvent('tool_use', { name: block.name, input: block.input as Record<string, unknown> })
          }
        }
      }

      if (event.type === 'result') {
        if (event.subtype === 'success') {
          ws.send(JSON.stringify({ type: 'agent_done', result: event.result }))
          logEvent('agent_done', { result: event.result as unknown as Record<string, unknown> })
        } else {
          ws.send(JSON.stringify({ type: 'agent_error', message: 'Agent ended with error' }))
          logEvent('agent_error', { message: 'Agent ended with error' })
        }
        break
      }

      if (event.type === 'system' && event.subtype === 'init') {
        // 连接初始化，不需要特殊处理
        continue
      }
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    logEvent('agent_error', { message })
    if (ws.readyState === ws.OPEN) {
      ws.send(JSON.stringify({ type: 'agent_error', message }))
    }
  }
  return newId
}
