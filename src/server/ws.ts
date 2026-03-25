import type { FastifyInstance } from 'fastify'
import type WebSocket from 'ws'

let activeSocket: WebSocket | null = null

export function setupWs(fastify: FastifyInstance): void {
  fastify.get('/ws', { websocket: true }, (socket: WebSocket) => {
    // Reject new connection if there is already an active one
    if (activeSocket && activeSocket.readyState === activeSocket.OPEN) {
      socket.close(4000, 'already_connected')
      return
    }

    activeSocket = socket
    broadcast('connected', { message: 'AgentCart connected' })

    socket.on('close', () => {
      if (activeSocket === socket) {
        activeSocket = null
      }
    })

    socket.on('error', () => {
      if (activeSocket === socket) {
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
