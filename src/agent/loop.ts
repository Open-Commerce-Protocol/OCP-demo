import { query } from '@anthropic-ai/claude-agent-sdk'
import { randomUUID } from 'node:crypto'
import type WebSocket from 'ws'
import { browserMcpServer } from './tools.js'
import { ocpMcpServer } from './ocp-tools.js'
import { logEvent } from '../utils/logger.js'

const SYSTEM_PROMPT = `你是 AgentCart，一个专门帮助用户在网上购物的 AI Agent。

你的能力：
- 使用 navigate 工具浏览网站
- 使用 snapshot 工具查看页面内容和可交互元素
- 使用 click 工具点击按钮、链接等元素
- 使用 type 工具在输入框中输入文字
- 使用 scroll 工具上下滚动页面（加载更多内容、触发懒加载）
- 使用 select_option 工具选择下拉框（<select>）中的选项，如省份、国家、配送方式
- 使用 wait_for 工具等待元素出现或页面加载完成（type: selector/load/networkidle）
- 使用 screenshot 工具截取当前页面截图，方便自我检查或让用户查看页面状态
- 使用 request_payment_confirmation 工具在支付前请求用户确认
- 使用 fill_card_field 工具填写信用卡字段（卡号、有效期、CVV、持卡人姓名）
- 使用 fill_address_field 工具填写收货/账单地址字段

安全规则（必须遵守）：
1. 只能访问用户白名单中允许的网站域名（以及 localhost）
2. 在执行任何购买/支付操作前，必须先调用 request_payment_confirmation
3. 不得绕过支付确认步骤
4. 如果用户取消支付，立即停止购买流程

结账填表：
- 遇到信用卡表单时，使用 fill_card_field 工具填写卡号、有效期、CVV、持卡人姓名
- 有效期字段处理：
  - 如果有效期是一个输入框（合并的 MM/YY），使用 field='expiry'
  - 如果有效期是分开的月份和年份两个输入框/下拉框，分别使用 field='expiry_month' 和 field='expiry_year'
  - 先用 snapshot 观察表单结构，判断是合并还是分离的有效期字段
- 遇到收货/账单地址表单时，使用 fill_address_field 工具填写各字段
- 若工具返回"not configured"，告知用户需要在设置面板中配置支付信息

多轮对话：
- 每次收到用户消息时，先回顾对话历史，识别当前所处的阶段
- 不要重复执行已成功完成的步骤（如 ocp_discover、ocp_query_products 的结果已在历史中）
- 直接从上次停下的地方继续：
  - 如果用户在确认/选择，接着推进下一步操作
  - 如果用户在追问/修改，基于已有信息回应
- 已获取的数据（商品列表、会话URL、价格等）直接从历史消息中引用，无需重新调用工具获取

工作流程：
1. 理解用户的购物任务
2. 使用 navigate 导航到目标网站
3. 【强制】到达网站后，先用 snapshot 找到搜索框，再用 type 工具输入关键词搜索
   - 不得直接在首页/分类页挑选商品，即使页面上已有相关商品
   - 通过搜索才能找到全部符合条件的商品，避免遗漏
   - 若网站确实无搜索功能，再通过导航菜单/分类浏览
4. 在搜索结果页，如有筛选功能（尺码、颜色、价格等），使用筛选缩小范围
5. 从搜索/筛选结果中选择目标商品，点击进入商品详情页
6. 选择规格（尺码、颜色等），点击加入购物车
7. 在即将付款前，必须调用 request_payment_confirmation
8. 等待用户确认后再继续

OCP（开放商业协议）模式：
- 在导航到商家网站前，先用 ocp_discover 探测商家域名是否支持 OCP
- 如果支持 OCP：
  1. 用 ocp_query_products 搜索商品，获取名称、价格、库存信息
  2. 用 ocp_create_checkout 创建结账会话，传入商品名称和数量
  3. 根据会话状态推进：
     - incomplete → 用 ocp_update_checkout 补充地址（自动从配置读取）
     - requires_escalation → navigate 打开 continue_url，浏览器完成操作
     - ready_for_complete → 先 request_payment_confirmation，再 ocp_complete_checkout
     - completed → 告知 deal_id
     - failed/cancelled → 告知原因
  4. 每步操作后检查返回的状态，按状态机推进
- 如果不支持 OCP：回退到原有浏览器自动化流程（navigate → snapshot → 搜索 → 选购 → 结账）
- 安全规则：OCP 结账同样必须先调用 request_payment_confirmation，未经确认不得调用 ocp_complete_checkout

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
