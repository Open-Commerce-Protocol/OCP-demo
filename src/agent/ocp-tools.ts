import { tool, createSdkMcpServer } from '@anthropic-ai/claude-agent-sdk'
import { z } from 'zod'
import {
  discoverOcp,
  createCheckoutSession,
  updateCheckoutSession,
  completeCheckout,
  getCheckoutStatus,
} from '../ocp/client.js'
import { getConfig } from '../config/user.js'
import { logEvent } from '../utils/logger.js'
import type { OcpPurchaseIntent, OcpDelegatedPaymentCredential } from '../ocp/types.js'

const ocpDiscoverTool = tool(
  'ocp_discover',
  'Discover if a merchant domain supports OCP (Open Commerce Protocol). Returns the merchant profile with capabilities, or indicates OCP is not supported.',
  {
    domain: z.string().describe('The merchant domain to check, e.g. "shop.example.com" or "localhost:4000"'),
  },
  async ({ domain }) => {
    logEvent('ocp_discover', { domain })
    try {
      const profile = await discoverOcp(domain)
      if (!profile) {
        return {
          content: [{
            type: 'text' as const,
            text: `Domain "${domain}" does not support OCP. Use browser automation instead.`,
          }],
        }
      }
      const checkoutService = profile.services.find(s => s.type === 'checkout')
      const baseUrl = checkoutService
        ? (checkoutService.url.startsWith('http')
          ? checkoutService.url
          : `http://${domain}${checkoutService.url}`)
        : null

      return {
        content: [{
          type: 'text' as const,
          text: `OCP supported!\nMerchant: ${profile.merchant_name}\nVersion: ${profile.ocp_version}\nCapabilities: ${profile.services.map(s => s.type).join(', ')}\nCheckout base URL: ${baseUrl ?? 'N/A'}`,
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `OCP discovery failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const ocpCreateCheckoutTool = tool(
  'ocp_create_checkout',
  'Create a new OCP checkout session with the merchant. Returns the session state including any required fields.',
  {
    base_url: z.string().describe('The OCP checkout base URL from ocp_discover (e.g. "http://localhost:4000/ocp")'),
    items: z.array(z.object({
      name: z.string(),
      quantity: z.number().default(1),
      unit_price: z.number().optional(),
      currency: z.string().optional(),
      url: z.string().optional(),
      sku: z.string().optional(),
    })).describe('Items to purchase'),
    max_total: z.number().optional().describe('Maximum total the user is willing to pay'),
    currency: z.string().optional().describe('Currency code, e.g. "USD", "CNY"'),
  },
  async ({ base_url, items, max_total, currency }) => {
    logEvent('ocp_create_checkout', { base_url, itemCount: items.length })
    try {
      const intent: OcpPurchaseIntent = { items, max_total, currency }
      const session = await createCheckoutSession(base_url, intent)
      return {
        content: [{
          type: 'text' as const,
          text: formatSession(session),
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `OCP create checkout failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const ocpUpdateCheckoutTool = tool(
  'ocp_update_checkout',
  'Update an OCP checkout session, e.g. provide shipping address or select shipping method.',
  {
    session_url: z.string().describe('The session URL from ocp_create_checkout'),
    shipping_address: z.object({
      first_name: z.string().optional(),
      last_name: z.string().optional(),
      street: z.string(),
      city: z.string(),
      state: z.string().optional(),
      zip: z.string(),
      country: z.string(),
      phone: z.string().optional(),
    }).optional().describe('Shipping address to set'),
    selected_shipping_method: z.string().optional().describe('Shipping method ID to select'),
    promo_code: z.string().optional().describe('Promo/coupon code to apply'),
  },
  async ({ session_url, shipping_address, selected_shipping_method, promo_code }) => {
    logEvent('ocp_update_checkout', { session_url })
    try {
      const session = await updateCheckoutSession(session_url, {
        shipping_address,
        selected_shipping_method,
        promo_code,
      })
      return {
        content: [{
          type: 'text' as const,
          text: formatSession(session),
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `OCP update checkout failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const ocpCompleteCheckoutTool = tool(
  'ocp_complete_checkout',
  'Complete an OCP checkout by submitting payment credentials from stored card config. MUST call request_payment_confirmation before this.',
  {
    session_url: z.string().describe('The session URL to complete'),
    max_charge: z.number().describe('Maximum amount authorized for this charge'),
    currency: z.string().describe('Currency code, e.g. "USD", "CNY"'),
  },
  async ({ session_url, max_charge, currency }) => {
    logEvent('ocp_complete_checkout', { session_url, max_charge, currency })
    try {
      const config = getConfig()
      const card = config.payment?.card
      if (!card?.number || !card?.expiry || !card?.cvv || !card?.name) {
        return {
          content: [{
            type: 'text' as const,
            text: 'Card info not fully configured. Ask user to set payment info in settings.',
          }],
          isError: true,
        }
      }

      const credential: OcpDelegatedPaymentCredential = {
        type: 'delegated_card',
        card_number: card.number,
        card_expiry: card.expiry,
        card_cvv: card.cvv,
        card_name: card.name,
        max_charge,
        currency,
        expires_at: new Date(Date.now() + 10 * 60_000).toISOString(),
      }

      const session = await completeCheckout(session_url, credential)
      return {
        content: [{
          type: 'text' as const,
          text: formatSession(session),
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `OCP complete checkout failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

const ocpCheckStatusTool = tool(
  'ocp_check_status',
  'Check the current status of an OCP checkout session.',
  {
    session_url: z.string().describe('The session URL to check'),
  },
  async ({ session_url }) => {
    logEvent('ocp_check_status', { session_url })
    try {
      const session = await getCheckoutStatus(session_url)
      return {
        content: [{
          type: 'text' as const,
          text: formatSession(session),
        }],
      }
    } catch (err) {
      return {
        content: [{ type: 'text' as const, text: `OCP check status failed: ${String(err)}` }],
        isError: true,
      }
    }
  },
)

function formatSession(s: {
  session_id: string
  session_url: string
  state: string
  total?: number
  currency?: string
  continue_url?: string
  deal_id?: string
  message?: string
  required_fields?: string[]
}): string {
  const lines = [
    `State: ${s.state}`,
    `Session URL: ${s.session_url}`,
  ]
  if (s.total !== undefined) lines.push(`Total: ${s.currency ?? ''} ${s.total}`)
  if (s.required_fields?.length) lines.push(`Required fields: ${s.required_fields.join(', ')}`)
  if (s.continue_url) lines.push(`Continue URL (browser): ${s.continue_url}`)
  if (s.deal_id) lines.push(`Deal ID: ${s.deal_id}`)
  if (s.message) lines.push(`Message: ${s.message}`)
  return lines.join('\n')
}

export const ocpMcpServer = createSdkMcpServer({
  name: 'ocp',
  tools: [
    ocpDiscoverTool,
    ocpCreateCheckoutTool,
    ocpUpdateCheckoutTool,
    ocpCompleteCheckoutTool,
    ocpCheckStatusTool,
  ],
})
