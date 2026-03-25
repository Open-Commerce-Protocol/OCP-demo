import path from 'node:path'
import { fileURLToPath } from 'node:url'
import Fastify from 'fastify'
import fastifyStatic from '@fastify/static'
import fastifyWebSocket from '@fastify/websocket'
import { getConfig, saveConfig } from '../config/user.js'
import type { PaymentConfig, SmtpConfig } from '../config/user.js'
import { verifyOtp } from '../payment/otp.js'
import type WebSocket from 'ws'
import { setupWs, getActiveSocket } from './ws.js'
import { runAgent } from '../agent/loop.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
// compiled: dist/server/server/http.js → ../../ui = dist/ui
// tsx dev:  src/server/http.ts          → ../../dist/ui = dist/ui
const inDist = __dirname.split(path.sep).includes('dist')
const UI_DIR = inDist
  ? path.resolve(__dirname, '../../ui')
  : path.resolve(__dirname, '../../dist/ui')

let currentSessionId: string | null = null

export async function createServer() {
  const config = getConfig()
  const port = config.server_port ?? 3000

  const fastify = Fastify({ logger: false })

  await fastify.register(fastifyWebSocket)

  await fastify.register(fastifyStatic, {
    root: UI_DIR,
    prefix: '/',
  })

  setupWs(fastify)

  fastify.post<{ Body: { task: string } }>('/chat', async (req, reply) => {
    const { task } = req.body
    if (!task || typeof task !== 'string') {
      return reply.status(400).send({ error: 'task is required' })
    }
    const ws = getActiveSocket()
    if (!ws) {
      return reply.status(503).send({ error: 'No WebSocket connection' })
    }
    // Run agent asynchronously, don't wait for completion
    runAgent(task, ws as WebSocket, currentSessionId).then((id) => {
      currentSessionId = id
    }).catch((err: Error) => {
      console.error('[agent error]', err)
    })
    return reply.send({ ok: true })
  })

  fastify.post('/chat/reset', async (_req, reply) => {
    currentSessionId = null
    return reply.send({ ok: true })
  })

  fastify.post<{ Body: { code: string } }>('/otp/confirm', async (req, reply) => {
    const { code } = req.body
    if (!code || typeof code !== 'string') {
      return reply.status(400).send({ error: 'code is required' })
    }
    const ok = verifyOtp(code)
    return reply.send({ ok })
  })

  fastify.get('/config/payment', async (_req, reply) => {
    const cfg = getConfig()
    return reply.send({ payment: cfg.payment ?? {} })
  })

  fastify.post<{ Body: { payment: PaymentConfig } }>('/config/payment', async (req, reply) => {
    const { payment } = req.body
    saveConfig({ payment })
    return reply.send({ ok: true })
  })

  fastify.get('/config/domains', async (_req, reply) => {
    const cfg = getConfig()
    return reply.send({ allowed_domains: cfg.allowed_domains ?? [] })
  })

  fastify.post<{ Body: { allowed_domains: string[] } }>('/config/domains', async (req, reply) => {
    const { allowed_domains } = req.body
    saveConfig({ allowed_domains })
    return reply.send({ ok: true })
  })

  type EmailBody = {
    email: string
    email_provider: 'resend' | 'smtp'
    resend_api_key?: string
    smtp?: SmtpConfig
  }

  fastify.get('/config/email', async (_req, reply) => {
    const cfg = getConfig()
    return reply.send({
      email: cfg.email ?? '',
      email_provider: cfg.email_provider ?? 'resend',
      resend_api_key: cfg.resend_api_key ?? '',
      smtp: cfg.smtp ?? {},
    })
  })

  fastify.post<{ Body: EmailBody }>('/config/email', async (req, reply) => {
    const { email, email_provider, resend_api_key, smtp } = req.body
    saveConfig({ email, email_provider, resend_api_key, smtp })
    return reply.send({ ok: true })
  })

  fastify.get('/', async (_req, reply) => {
    return reply.sendFile('index.html')
  })

  await fastify.listen({ port, host: '127.0.0.1' })
  console.log(`\x1b[32m✓\x1b[0m AgentCart server listening on http://127.0.0.1:${port}`)
  return fastify
}
