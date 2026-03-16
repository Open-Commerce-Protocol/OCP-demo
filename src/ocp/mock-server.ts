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

type StoredSession = {
  session: OcpCheckoutSession
  intent: OcpPurchaseIntent
}

const sessions = new Map<string, StoredSession>()

const MERCHANT_NAME = 'OCP Mock Store'

const profile: OcpProfile = {
  ocp_version: '0.1.0',
  merchant_name: MERCHANT_NAME,
  services: [
    { type: 'checkout', url: '/ocp' },
  ],
}

export async function startMockOcpServer(port = 4000): Promise<void> {
  const app = Fastify({ logger: false })

  // Discovery endpoint
  app.get('/.well-known/ocp', async (_req, reply) => {
    return reply.send(profile)
  })

  // Create checkout session
  app.post<{ Body: OcpPurchaseIntent }>('/ocp/checkout', async (req, reply) => {
    const intent = req.body
    const id = randomUUID()
    const baseUrl = `http://localhost:${port}`

    // Calculate total from items
    let total = 0
    for (const item of intent.items ?? []) {
      total += (item.unit_price ?? 0) * (item.quantity ?? 1)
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

    sessions.set(id, { session, intent })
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
        // Remove shipping_address from required_fields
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

      session.state = 'completed'
      session.deal_id = `deal_${randomUUID().slice(0, 8)}`
      session.message = 'Order placed successfully'

      return reply.send(session)
    },
  )

  // Escalation simulation: POST /ocp/checkout/:id/escalate
  // Sets state to requires_escalation with a continue_url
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
