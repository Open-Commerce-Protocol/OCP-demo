import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import { getPage } from '../browser/session.js'
import { isUrlAllowed } from '../config/whitelist.js'
import { generateOtp, registerOtpWaiter, cancelOtp } from '../payment/otp.js'
import { sendOtpEmail } from '../payment/mailer.js'
import { getConfig } from '../config/user.js'
import { broadcast } from '../server/ws.js'
import { logEvent } from '../utils/logger.js'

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
  'Click on an element. Use the ref from snapshot output, e.g. role=button[name="Submit"] or a CSS selector.',
  { ref: z.string().describe('ARIA role selector from snapshot (e.g. role=button[name="XXXL"]) or a CSS selector') },
  async ({ ref }) => {
    // Step 1: normal click
    try {
      const page = await getPage()
      await page.locator(ref).first().click({ timeout: 5_000 })
      return { content: [{ type: 'text' as const, text: `Clicked: ${ref}` }] }
    } catch {
      // Step 2: scrollIntoView + force click (bypasses sticky header interception)
      try {
        const page = await getPage()
        const el = await page.locator(ref).first().elementHandle({ timeout: 3_000 })
        if (el) {
          await page.evaluate((e: Element) => e.scrollIntoView({ block: 'center' }), el)
          await page.waitForTimeout(300)
        }
        await page.locator(ref).first().click({ force: true, timeout: 5_000 })
        return { content: [{ type: 'text' as const, text: `Clicked (force): ${ref}` }] }
      } catch {
        // Step 3: JS evaluate click - bypasses viewport bounds (handles fixed/sticky buttons)
        try {
          const page3 = await getPage()
          const count = await page3.locator(ref).count()
          for (let i = 0; i < Math.min(count, 5); i++) {
            try {
              const h = await page3.locator(ref).nth(i).elementHandle({ timeout: 2_000 })
              if (h) {
                await page3.evaluate((el: Element) => (el as HTMLElement).click(), h)
                await h.dispose()
                return { content: [{ type: 'text' as const, text: `Clicked (js[${i}]): ${ref}` }] }
              }
            } catch { /* try next */ }
          }
        } catch { /* fall through to error */ }

        // All steps failed - log and return error with auto-snapshot
        let err3: unknown
        try { /* capture last error context */ } catch (e) { err3 = e }
        const errorName = err3 instanceof Error ? err3.constructor.name : 'ClickError'
        const errorMsg = err3 instanceof Error ? err3.message : `All click strategies failed for: ${ref}`
        logEvent('tool_error', { tool: 'click', ref, errorName, errorMsg })

        // Auto-snapshot to give the Agent context about the current page state
        let snapshotText = ''
        try {
          const page = await getPage()
          const url = page.url()
          const raw = await page.locator('body').ariaSnapshot()
          snapshotText = `\n\nCurrent page state (auto-snapshot):\nURL: ${url}\n${annotateAriaSnapshot(raw)}`
        } catch {
          // snapshot failure is non-fatal
        }

        return {
          content: [{ type: 'text' as const, text: `Click failed (all strategies): ${ref}${snapshotText}` }],
          isError: true,
        }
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

const INTERACTIVE_ROLES = new Set([
  'button', 'link', 'textbox', 'combobox', 'listbox', 'option',
  'checkbox', 'radio', 'menuitem', 'tab', 'treeitem', 'spinbutton',
  'searchbox', 'slider', 'switch',
])

// Annotate ARIA snapshot YAML lines with Playwright role selectors.
// Input line example:  "  - button \"XXXL\""
// Output line example: "  - button \"XXXL\" → ref: role=button[name=\"XXXL\"]"
function annotateAriaSnapshot(yaml: string): string {
  // Pattern: optional indent, dash, role, optional quoted name
  const lineRe = /^(\s*-\s+)(\w[\w-]*)(?:\s+"((?:[^"\\]|\\.)*)")?(.*)$/
  return yaml.split('\n').map(line => {
    const m = lineRe.exec(line)
    if (!m) return line
    const [, prefix, role, name, rest] = m
    if (INTERACTIVE_ROLES.has(role) && name !== undefined) {
      const escapedName = name.replace(/"/g, '\\"')
      return `${prefix}${role} "${name}"${rest} → ref: role=${role}[name="${escapedName}"]`
    }
    return line
  }).join('\n')
}

const snapshotTool = tool(
  'snapshot',
  'Take an accessibility snapshot of the current page to understand its structure, content and interactive elements',
  {},
  async () => {
    try {
      const page = await getPage()
      const url = page.url()
      const title = await page.title()

      const raw = await page.locator('body').ariaSnapshot()
      const snapshotText = annotateAriaSnapshot(raw)

      return {
        content: [{
          type: 'text' as const,
          text: `URL: ${url}\nTitle: ${title}\n\nAccessibility Tree:\n${snapshotText}`,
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

    // Generate OTP
    const otp = generateOtp()

    // Notify frontend to enter payment waiting state
    broadcast('payment_hold', { order_summary, amount })
    logEvent('payment_hold', { order_summary, amount })

    // Send OTP email
    try {
      await sendOtpEmail(otp, config.email, order_summary, amount)
    } catch (err) {
      broadcast('agent_error', { message: `Failed to send email: ${String(err)}` })
      cancelOtp()
      return {
        content: [{ type: 'text' as const, text: `Failed to send OTP email: ${String(err)}. Payment cancelled.` }],
        isError: true,
      }
    }

    // Wait for user confirmation (Promise resolved by verifyOtp or cancelOtp)
    try {
      await new Promise<string>((resolve, reject) => {
        registerOtpWaiter(resolve, reject)
      })
      broadcast('payment_result', { ok: true })
      logEvent('payment_result', { ok: true })
      return {
        content: [{ type: 'text' as const, text: 'Payment confirmed by user. You may proceed with the purchase.' }],
      }
    } catch (err) {
      broadcast('payment_result', { ok: false })
      logEvent('payment_result', { ok: false })
      return {
        content: [{ type: 'text' as const, text: `Payment not confirmed: ${String(err)}. Do not proceed with purchase.` }],
        isError: true,
      }
    }
  },
)

const CARD_FIELD_SELECTORS: Record<string, string[]> = {
  number:       ['input[name="number"]', 'input[autocomplete="cc-number"]', 'input[placeholder*="Card"]', 'input[placeholder*="card"]', 'input'],
  expiry:       ['input[name="expiry"]', 'input[autocomplete="cc-exp"]', 'input[placeholder*="MM"]', 'input[placeholder*="expir"]', 'input'],
  expiry_month: ['input[name="expiry_month"]', 'input[autocomplete="cc-exp-month"]', 'select[autocomplete="cc-exp-month"]', 'input[placeholder*="MM"]', 'select[name*="month"]'],
  expiry_year:  ['input[name="expiry_year"]', 'input[autocomplete="cc-exp-year"]', 'select[autocomplete="cc-exp-year"]', 'input[placeholder*="YY"]', 'select[name*="year"]'],
  cvv:          ['input[name="verification_value"]', 'input[name="cvv"]', 'input[autocomplete="cc-csc"]', 'input[placeholder*="CVV"]', 'input[placeholder*="CVC"]', 'input[placeholder*="security"]', 'input'],
  name:         ['input[name="name"]', 'input[autocomplete="cc-name"]', 'input[placeholder*="name"]', 'input[placeholder*="Name"]', 'input'],
}

const fillCardFieldTool = tool(
  'fill_card_field',
  'Fill a credit card field using stored payment info. Automatically handles Shopify and other payment iframes.',
  {
    field: z.enum(['number', 'expiry', 'expiry_month', 'expiry_year', 'cvv', 'name'])
      .describe('Which card field to fill: number, expiry (MM/YY combined), expiry_month (month only), expiry_year (year only), cvv, or name (cardholder name)'),
    ref: z.string().describe('CSS selector for the input, or "iframeSelector >> inputSelector" for iframe fields'),
  },
  async ({ field, ref }) => {
    const config = getConfig()
    const card = config.payment?.card
    // For expiry_month/expiry_year, the source field is 'expiry'
    const sourceField = (field === 'expiry_month' || field === 'expiry_year') ? 'expiry' : field
    if (!card?.[sourceField]) {
      return { content: [{ type: 'text' as const, text: `Card ${sourceField} not configured. Ask user to set payment info in settings.` }], isError: true }
    }
    let value: string
    if (field === 'expiry_month') {
      value = card.expiry.split('/')[0]?.trim() ?? ''
    } else if (field === 'expiry_year') {
      value = card.expiry.split('/')[1]?.trim() ?? ''
    } else {
      value = card[field]
    }
    logEvent('fill_card_field', { field, ref, valueLength: value.length })
    const page = await getPage()

    // Strategy 1: direct page locator (non-iframe fields)
    try {
      logEvent('fill_card_field_strategy', { strategy: 1, field, ref, method: 'direct fill' })
      await page.locator(ref).first().fill(value, { timeout: 5_000 })
      logEvent('fill_card_field_success', { strategy: 1, field, ref })
      return { content: [{ type: 'text' as const, text: `Filled card ${field} into ${ref}` }] }
    } catch { logEvent('fill_card_field_fallthrough', { strategy: 1, field, ref }) }

    // Strategy 2: frameLocator split on ">>"
    if (ref.includes('>>')) {
      const parts = ref.split('>>')
      const iframeSel = parts[0].trim()
      const inputSel = parts[1].trim()
      logEvent('fill_card_field_strategy', { strategy: 2, field, iframeSel, inputSel })
      // Try fill() then pressSequentially fallback (Shopify/Stripe need keyboard events)
      try {
        const loc = page.frameLocator(iframeSel).locator(inputSel).first()
        try {
          await loc.fill(value, { timeout: 5_000 })
          logEvent('fill_card_field_success', { strategy: 2, field, method: 'fill' })
          return { content: [{ type: 'text' as const, text: `Filled card ${field} via frameLocator(${iframeSel}) >> ${inputSel}` }] }
        } catch { /* fall through to pressSequentially */ }
        await loc.click({ timeout: 3_000 })
        await loc.press('Control+a')
        await loc.pressSequentially(value, { delay: 50 })
        logEvent('fill_card_field_success', { strategy: 2, field, method: 'pressSequentially' })
        return { content: [{ type: 'text' as const, text: `Filled card ${field} (pressSequentially) via frameLocator(${iframeSel}) >> ${inputSel}` }] }
      } catch { logEvent('fill_card_field_fallthrough', { strategy: 2, field }) }
    }

    // Strategy 3: enumerate non-main frames with field heuristics
    const iframeFrames = page.frames().filter(f => f !== page.mainFrame())
    const selectors = CARD_FIELD_SELECTORS[field] ?? ['input']
    const frameUrls = iframeFrames.map(f => f.url())
    logEvent('fill_card_field_strategy', { strategy: 3, field, frameCount: iframeFrames.length, frameUrls })
    for (const frame of iframeFrames) {
      for (const sel of selectors) {
        try {
          const loc = frame.locator(sel).first()
          const count = await loc.count()
          logEvent('fill_card_field_probe', { strategy: 3, field, frameUrl: frame.url(), selector: sel, count })
          if (count > 0) {
            // Try fill() first; Shopify/Stripe iframes may need pressSequentially
            try {
              await loc.fill(value, { timeout: 5_000 })
              logEvent('fill_card_field_success', { strategy: 3, field, method: 'fill', frameUrl: frame.url(), selector: sel })
              return { content: [{ type: 'text' as const, text: `Filled card ${field} in frame "${frame.url()}" via ${sel}` }] }
            } catch { /* fall through to pressSequentially */ }
            // Fallback: click to focus, select all, type key by key
            await loc.click({ timeout: 3_000 })
            await loc.press('Control+a')
            await loc.pressSequentially(value, { delay: 50 })
            logEvent('fill_card_field_success', { strategy: 3, field, method: 'pressSequentially', frameUrl: frame.url(), selector: sel })
            return { content: [{ type: 'text' as const, text: `Filled card ${field} (pressSequentially) in frame "${frame.url()}" via ${sel}` }] }
          }
        } catch { continue }
      }
    }

    // All strategies failed — return diagnostic info
    const allFrameUrls = page.frames().map(f => f.url()).join(', ')
    logEvent('fill_card_field_failed', { field, ref, pageUrl: page.url(), frameUrls: allFrameUrls })
    return {
      content: [{ type: 'text' as const, text: `fill_card_field failed for ${field}: all strategies exhausted. Page URL: ${page.url()}. Frames: [${allFrameUrls}]` }],
      isError: true,
    }
  },
)

const fillAddressFieldTool = tool(
  'fill_address_field',
  'Fill a shipping/billing address field using stored address info. Use during checkout when filling name, street, city, state, zip, country or phone.',
  {
    field: z.enum(['first_name', 'last_name', 'street', 'city', 'state', 'zip', 'country', 'phone'])
      .describe('Which address field to fill'),
    ref: z.string().describe('CSS selector or ARIA role selector for the target input field'),
  },
  async ({ field, ref }) => {
    const config = getConfig()
    const address = config.payment?.address
    const value = address?.[field]
    if (!value) {
      return { content: [{ type: 'text' as const, text: `Address ${field} not configured. Ask user to set payment info in settings.` }], isError: true }
    }
    try {
      const page = await getPage()
      await page.locator(ref).first().fill(value, { timeout: 10_000 })
      return { content: [{ type: 'text' as const, text: `Filled address ${field} into ${ref}` }] }
    } catch (err) {
      return { content: [{ type: 'text' as const, text: `fill_address_field failed: ${String(err)}` }], isError: true }
    }
  },
)

const scrollTool = tool(
  'scroll',
  'Scroll the page up or down to reveal more content or trigger lazy loading',
  {
    direction: z.enum(['up', 'down']).describe('Scroll direction'),
    amount: z.number().optional().describe('Pixels to scroll (default 500)'),
  },
  async ({ direction, amount = 500 }) => {
    try {
      const page = await getPage()
      const delta = direction === 'down' ? amount : -amount
      await page.evaluate((y: number) => window.scrollBy(0, y), delta)
      return { content: [{ type: 'text' as const, text: `Scrolled ${direction} by ${amount}px` }] }
    } catch (err) {
      return { content: [{ type: 'text' as const, text: `Scroll failed: ${String(err)}` }], isError: true }
    }
  },
)

const selectOptionTool = tool(
  'select_option',
  'Select an option in a <select> dropdown element (e.g. province, country, shipping method)',
  {
    ref: z.string().describe('CSS selector or ARIA role selector for the <select> element'),
    value: z.string().describe('Option value or visible label text to select'),
  },
  async ({ ref, value }) => {
    try {
      const page = await getPage()
      await page.locator(ref).first().selectOption(value, { timeout: 10_000 })
      return { content: [{ type: 'text' as const, text: `Selected "${value}" in ${ref}` }] }
    } catch (err) {
      return { content: [{ type: 'text' as const, text: `select_option failed: ${String(err)}` }], isError: true }
    }
  },
)

const waitForTool = tool(
  'wait_for',
  'Wait for a CSS selector to appear, or for the page to finish loading / network to be idle',
  {
    type: z.enum(['selector', 'load', 'networkidle']).describe(
      'selector: wait for a CSS selector; load: wait for page load event; networkidle: wait for no network requests',
    ),
    value: z.string().optional().describe('CSS selector (required when type=selector)'),
  },
  async ({ type, value }) => {
    try {
      const page = await getPage()
      if (type === 'selector') {
        if (!value) return { content: [{ type: 'text' as const, text: 'wait_for selector: value is required' }], isError: true }
        await page.waitForSelector(value, { timeout: 15_000 })
        return { content: [{ type: 'text' as const, text: `Selector "${value}" appeared` }] }
      } else {
        await page.waitForLoadState(type, { timeout: 15_000 })
        return { content: [{ type: 'text' as const, text: `Page reached state: ${type}` }] }
      }
    } catch (err) {
      return { content: [{ type: 'text' as const, text: `wait_for failed: ${String(err)}` }], isError: true }
    }
  },
)

const screenshotTool = tool(
  'screenshot',
  'Take a JPEG screenshot of the current viewport. Use this to visually verify the page state or show the user what is on screen.',
  {},
  async () => {
    try {
      const page = await getPage()
      const buffer = await page.screenshot({ type: 'jpeg', quality: 70 })
      const base64 = buffer.toString('base64')
      const dataUrl = `data:image/jpeg;base64,${base64}`
      broadcast('screenshot', { dataUrl })
      return { content: [{ type: 'text' as const, text: `Screenshot taken (${buffer.length} bytes). Image has been sent to the UI.` }] }
    } catch (err) {
      return { content: [{ type: 'text' as const, text: `Screenshot failed: ${String(err)}` }], isError: true }
    }
  },
)

export const browserMcpServer = createSdkMcpServer({
  name: 'browser',
  tools: [
    navigateTool, clickTool, typeTool, snapshotTool,
    scrollTool, selectOptionTool, waitForTool, screenshotTool,
    requestPaymentConfirmationTool, fillCardFieldTool, fillAddressFieldTool,
  ],
})
