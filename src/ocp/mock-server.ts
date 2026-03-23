import Fastify from 'fastify'
import { randomUUID } from 'node:crypto'
import type {
  OcpProfile,
  OcpCheckoutSession,
  OcpPurchaseIntent,
  OcpSessionUpdate,
  OcpDelegatedPaymentCredential,
  NegotiationState,
} from './types.js'
import { initDb, searchProducts, findProductByNameOrSku, deductStock, createOrder, getProducts } from './db.js'
import type Database from 'better-sqlite3'

type ResolvedItem = { product_id: number; quantity: number; unit_price: number }

type StoredSession = {
  session: OcpCheckoutSession
  intent: OcpPurchaseIntent
  resolved_items: ResolvedItem[]
}

const sessions = new Map<string, StoredSession>()

const MERCHANT_NAME = 'OCP Mock Store'

const profile: OcpProfile = {
  ocp_version: '0.1.0',
  merchant_name: MERCHANT_NAME,
  services: [
    { type: 'checkout', url: '/ocp' },
    { type: 'inventory', url: '/ocp/products' },
  ],
}

function buildStorefrontHtml(db: Database.Database, _port: number): string {
  const products = getProducts(db)
  const rows = products.map(p => `
    <div style="border:1px solid #ddd;border-radius:8px;padding:16px;width:220px;">
      <h3 style="margin:0 0 8px">${p.name}</h3>
      <p style="color:#666;font-size:13px;margin:4px 0">${p.description ?? ''}</p>
      <p style="font-size:12px;color:#999">SKU: ${p.sku}</p>
      <p style="font-weight:bold;font-size:18px;margin:8px 0">$${p.price.toFixed(2)} ${p.currency}</p>
      <p style="color:${p.stock_quantity > 0 ? '#2a2' : '#c00'}">
        ${p.stock_quantity > 0 ? `In stock (${p.stock_quantity})` : 'Out of stock'}
      </p>
      <span style="background:#eef;padding:2px 8px;border-radius:4px;font-size:12px">${p.category ?? ''}</span>
    </div>
  `).join('')

  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"><title>${MERCHANT_NAME}</title></head>
<body style="font-family:system-ui;max-width:1000px;margin:0 auto;padding:20px">
  <h1>${MERCHANT_NAME}</h1>
  <p>OCP-enabled mock store — <a href="/.well-known/ocp">Discovery</a> | <a href="/ocp/products">Products API</a></p>
  <div style="display:flex;flex-wrap:wrap;gap:16px">${rows}</div>
</body></html>`
}

export async function startMockOcpServer(port = 4000): Promise<void> {
  const db = initDb()
  const app = Fastify({ logger: false })

  // HTML storefront
  app.get('/', async (_req, reply) => {
    return reply.type('text/html').send(buildStorefrontHtml(db, port))
  })

  // Discovery endpoint
  app.get('/.well-known/ocp', async (_req, reply) => {
    return reply.send(profile)
  })

  // Product list / search
  app.get<{ Querystring: { keyword?: string; category?: string; max_price?: string } }>(
    '/ocp/products',
    async (req, reply) => {
      const { keyword, category, max_price } = req.query
      const maxPrice = max_price ? parseFloat(max_price) : undefined
      const products = searchProducts(db, keyword, category, maxPrice)
      return reply.send({ products, total_count: products.length })
    },
  )

  // Single product detail
  app.get<{ Params: { id: string } }>('/ocp/products/:id', async (req, reply) => {
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(parseInt(req.params.id, 10))
    if (!product) return reply.status(404).send({ error: 'Product not found' })
    return reply.send(product)
  })

  // Create checkout session
  app.post<{ Body: OcpPurchaseIntent }>('/ocp/checkout', async (req, reply) => {
    const intent = req.body
    const id = randomUUID()
    const baseUrl = `http://localhost:${port}`

    // Resolve items: look up products by name/sku, fill in real prices
    const resolvedItems: ResolvedItem[] = []
    let total = 0
    for (const item of intent.items ?? []) {
      const product = findProductByNameOrSku(db, item.sku ?? item.name)
      if (!product) {
        return reply.status(400).send({
          error: `Product not found: "${item.sku ?? item.name}". Use GET /ocp/products to browse available products.`,
        })
      }
      const qty = item.quantity ?? 1
      resolvedItems.push({ product_id: product.id, quantity: qty, unit_price: product.price })
      total += product.price * qty
    }

    const needsAddress = !intent.shipping_address
    const session: OcpCheckoutSession = {
      session_id: id,
      session_url: `${baseUrl}/ocp/checkout/${id}`,
      state: needsAddress ? 'incomplete' : 'ready_for_complete',
      total,
      currency: intent.currency ?? 'USD',
      required_fields: needsAddress ? ['shipping_address'] : [],
    }

    sessions.set(id, { session, intent, resolved_items: resolvedItems })
    return reply.status(201).send(session)
  })

  // Get session status
  app.get<{ Params: { id: string } }>('/ocp/checkout/:id', async (req, reply) => {
    const stored = sessions.get(req.params.id)
    if (!stored) return reply.status(404).send({ error: 'Session not found' })
    return reply.send(stored.session)
  })

  // Update session (e.g. add shipping address)
  app.patch<{ Params: { id: string }; Body: OcpSessionUpdate }>(
    '/ocp/checkout/:id',
    async (req, reply) => {
      const stored = sessions.get(req.params.id)
      if (!stored) return reply.status(404).send({ error: 'Session not found' })

      const { session } = stored
      if (session.state === 'completed' || session.state === 'failed') {
        return reply.status(409).send({ error: `Session is ${session.state}` })
      }

      // Apply address update
      if (req.body.shipping_address) {
        stored.intent.shipping_address = req.body.shipping_address
        session.required_fields = (session.required_fields ?? []).filter(
          f => f !== 'shipping_address',
        )
      }

      // Advance state if all required fields are satisfied
      if (!session.required_fields?.length) {
        session.state = 'ready_for_complete'
      }

      return reply.send(session)
    },
  )

  // Complete checkout
  app.post<{ Params: { id: string }; Body: OcpDelegatedPaymentCredential }>(
    '/ocp/checkout/:id/complete',
    async (req, reply) => {
      const stored = sessions.get(req.params.id)
      if (!stored) return reply.status(404).send({ error: 'Session not found' })

      const { session } = stored
      if (session.state !== 'ready_for_complete') {
        return reply.status(409).send({
          error: `Cannot complete: session state is "${session.state}", expected "ready_for_complete"`,
        })
      }

      const credential = req.body
      // Basic validation
      if (!credential.card_number || credential.max_charge == null) {
        session.state = 'failed'
        session.message = 'Invalid payment credential'
        return reply.status(400).send(session)
      }

      // Check max_charge covers the total
      if (session.total && credential.max_charge < session.total) {
        session.state = 'failed'
        session.message = `max_charge (${credential.max_charge}) is less than total (${session.total})`
        return reply.status(400).send(session)
      }

      // Deduct stock for all items
      for (const item of stored.resolved_items) {
        const ok = deductStock(db, item.product_id, item.quantity)
        if (!ok) {
          session.state = 'failed'
          session.message = `Insufficient stock for product ID ${item.product_id}`
          return reply.status(409).send(session)
        }
      }

      // Record order
      const dealId = `deal_${randomUUID().slice(0, 8)}`
      createOrder(db, {
        deal_id: dealId,
        session_id: session.session_id,
        total: session.total ?? 0,
        currency: session.currency ?? 'USD',
        shipping_address: stored.intent.shipping_address
          ? JSON.stringify(stored.intent.shipping_address)
          : undefined,
        items: stored.resolved_items,
      })

      session.state = 'completed'
      session.deal_id = dealId
      session.message = 'Order placed successfully'

      return reply.send(session)
    },
  )

  // Escalation simulation
  app.post<{ Params: { id: string } }>(
    '/ocp/checkout/:id/escalate',
    async (req, reply) => {
      const stored = sessions.get(req.params.id)
      if (!stored) return reply.status(404).send({ error: 'Session not found' })

      const { session } = stored
      session.state = 'requires_escalation' as NegotiationState
      session.continue_url = `http://localhost:${port}/escalation-page/${session.session_id}`
      session.message = 'Additional verification required in browser'

      return reply.send(session)
    },
  )

  // Simple HTML page for escalation testing
  app.get<{ Params: { id: string } }>('/escalation-page/:id', async (req, reply) => {
    const stored = sessions.get(req.params.id)
    if (!stored) {
      return reply.status(404).type('text/html').send('<h1>Session not found</h1>')
    }
    return reply.type('text/html').send(`
      <html><body>
        <h1>Additional Verification</h1>
        <p>Session: ${req.params.id}</p>
        <button onclick="fetch('/ocp/checkout/${req.params.id}/resolve-escalation', {method:'POST'}).then(()=>document.getElementById('status').textContent='Resolved!')">
          Verify & Continue
        </button>
        <p id="status"></p>
      </body></html>
    `)
  })

  // Resolve escalation (browser-side action)
  app.post<{ Params: { id: string } }>(
    '/ocp/checkout/:id/resolve-escalation',
    async (req, reply) => {
      const stored = sessions.get(req.params.id)
      if (!stored) return reply.status(404).send({ error: 'Session not found' })

      stored.session.state = 'ready_for_complete'
      stored.session.continue_url = undefined
      stored.session.message = 'Escalation resolved'

      return reply.send(stored.session)
    },
  )

  await app.listen({ port, host: '0.0.0.0' })
  console.log(`OCP Mock Server running on http://localhost:${port}`)
}

// Allow running standalone: npx tsx src/ocp/mock-server.ts
const isMain = process.argv[1]?.replace(/\\/g, '/').endsWith('ocp/mock-server.ts')
  || process.argv[1]?.replace(/\\/g, '/').endsWith('ocp/mock-server.js')
if (isMain) {
  const port = parseInt(process.argv[2] ?? '4000', 10)
  startMockOcpServer(port).catch(err => {
    console.error('Failed to start OCP mock server:', err)
    process.exit(1)
  })
}
