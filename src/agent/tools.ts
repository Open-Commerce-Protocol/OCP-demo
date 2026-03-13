import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { getPage } from '../browser/session.js'
import { isUrlAllowed } from '../config/whitelist.js'
import { generateOtp, registerOtpWaiter, cancelOtp } from '../payment/otp.js'
import { sendOtpEmail } from '../payment/mailer.js'
import { getConfig } from '../config/user.js'
import { broadcast } from '../server/ws.js'

const navigateTool = tool(
  'navigate',
  'Navigate the browser to a URL. Only URLs in the allowed domains list are permitted.',
  { url: z.string().describe('The URL to navigate to') },
  async ({ url }) => {
    if (!isUrlAllowed(url)) {
      return {
        content: [{ type: 'text' as const, text: `Error: URL not allowed: ${url}. Only whitelisted domains are permitted.` }],
        isError: true,
      }
    }
    try {
      const page = await getPage()
      await page.goto(url, { timeout: 30_000 })
      const title = await page.title()
      return {
        content: [{ type: 'text' as const, text: `Navigated to: ${url}\nPage title: ${title}` }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Navigation failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const clickTool = tool(
  'click',
  'Click on an element identified by a CSS selector or ARIA role selector',
  { ref: z.string().describe('CSS selector or role selector (e.g. "button[name=Submit]", "role=button[name=Submit]")') },
  async ({ ref }) => {
    try {
      const page = await getPage()
      await page.locator(ref).first().click({ timeout: 10_000 })
      return { content: [{ type: 'text' as const, text: `Clicked: ${ref}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Click failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const typeTool = tool(
  'type',
  'Fill text into an input field',
  {
    ref: z.string().describe('CSS selector or role selector for the input field'),
    text: z.string().describe('Text to type into the field'),
  },
  async ({ ref, text }) => {
    try {
      const page = await getPage()
      await page.locator(ref).first().fill(text, { timeout: 10_000 })
      return { content: [{ type: 'text' as const, text: `Typed into ${ref}: ${text}` }] }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Type failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const snapshotTool = tool(
  'snapshot',
  'Take an accessibility snapshot of the current page to understand its structure, content and interactive elements',
  {},
  async () => {
    try {
      const page = await getPage()
      const url = page.url()
      const title = await page.title()

      // 尝试 _snapshotForAI（Playwright 扩展），回退到 accessibility.snapshot
      let snapshotText: string
      const pageAny = page as unknown as {
        _snapshotForAI?: () => Promise<{ full: string }>
        accessibility?: { snapshot: () => Promise<unknown> }
      }
      if (typeof pageAny._snapshotForAI === 'function') {
        const result = await pageAny._snapshotForAI()
        snapshotText = result.full
      } else if (typeof pageAny.accessibility?.snapshot === 'function') {
        const snapshot = await pageAny.accessibility.snapshot()
        snapshotText = JSON.stringify(snapshot, null, 2)
      } else {
        // 回退：获取页面文本内容
        // eslint-disable-next-line no-undef
        snapshotText = await page.evaluate(() => document.body.innerText).catch(() => '(no content)')
      }

      return {
        content: [{
          type: 'text' as const,
          text: `URL: ${url}\nTitle: ${title}\n\nAccessibility Snapshot:\n${snapshotText}`,
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Snapshot failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const requestPaymentConfirmationTool = tool(
  'request_payment_confirmation',
  'Request user confirmation before completing a payment. MUST be called before any purchase action. Sends an OTP to the user email and waits for confirmation.',
  {
    order_summary: z.string().describe('Brief description of what is being purchased'),
    amount: z.string().describe('Total amount including currency, e.g. "¥299.00"'),
  },
  async ({ order_summary, amount }) => {
    let config
    try {
      config = getConfig()
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `Config error: ${String(err)}` }],
        isError: true,
      }
    }

    // 生成 OTP
    const otp = generateOtp()

    // 通知前端进入支付等待状态
    broadcast('payment_hold', { order_summary, amount })

    // 发送 OTP 邮件
    try {
      await sendOtpEmail(otp, config.email, order_summary, amount)
    } catch (err) {
      broadcast('agent_error', { message: `邮件发送失败: ${String(err)}` })
      cancelOtp()
      return {
        content: [{ type: 'text' as const, text: `Failed to send OTP email: ${String(err)}. Payment cancelled.` }],
        isError: true,
      }
    }

    // 等待用户确认（Promise 由 verifyOtp 或 cancelOtp 解决）
    try {
      await new Promise<string>((resolve, reject) => {
        registerOtpWaiter(resolve, reject)
      })
      broadcast('payment_result', { ok: true })
      return {
        content: [{ type: 'text' as const, text: 'Payment confirmed by user. You may proceed with the purchase.' }],
      }
    } catch (err) {
      broadcast('payment_result', { ok: false })
      return {
        content: [{ type: 'text' as const, text: `Payment not confirmed: ${String(err)}. Do not proceed with purchase.` }],
        isError: true,
      }
    }
  },
)

export const browserMcpServer = createSdkMcpServer({
  name: 'browser',
  tools: [navigateTool, clickTool, typeTool, snapshotTool, requestPaymentConfirmationTool],
})
