import type { FastifyInstance } from 'fastify'
import type { SocketStream } from '@fastify/websocket'
import type WebSocket from 'ws'

let activeSocket: WebSocket | null = null

export function setupWs(fastify: FastifyInstance): void {
  fastify.get('/ws', { websocket: true }, (connection: SocketStream) => {
    const ws = connection.socket

    // 已有活跃连接时拒绝新连接
    if (activeSocket && activeSocket.readyState === activeSocket.OPEN) {
      ws.close(4000, 'already_connected')
      return
    }

    activeSocket = ws
    broadcast('connected', { message: 'AgentCart connected' })

    ws.on('close', () => {
      if (activeSocket === ws) {
        activeSocket = null
      }
    })

    ws.on('error', () => {
      if (activeSocket === ws) {
        activeSocket = null
      }
    })
  })
}

export function broadcast(type: string, data?: Record<string, unknown>): void {
  if (!activeSocket || activeSocket.readyState !== activeSocket.OPEN) {
    return
  }
  const payload = JSON.stringify({ type, ...data })
  activeSocket.send(payload)
}

export function getActiveSocket(): WebSocket | null {
  return activeSocket
}
