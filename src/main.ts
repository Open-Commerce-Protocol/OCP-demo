#!/usr/bin/env node
import { loadConfig } from './config/user.js'
import { EmailConfigMissingError, ChromeNotFoundError, ApiKeyMissingError } from './errors.js'
import { ensureChrome, isWsl } from './browser/chrome.js'
import { disconnectAll } from './browser/session.js'
import { createServer } from './server/http.js'
import type { FastifyInstance } from 'fastify'

// ANSI 颜色
const red = (s: string) => `\x1b[31m${s}\x1b[0m`
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`
const green = (s: string) => `\x1b[32m${s}\x1b[0m`
const bold = (s: string) => `\x1b[1m${s}\x1b[0m`

let server: FastifyInstance | null = null

async function bootstrap() {
  console.log(bold('\n▶ AgentCart starting...\n'))

  // 1. 加载配置（ApiKeyMissingError / EmailConfigMissingError 检查）
  let config
  try {
    config = loadConfig()
  } catch (err) {
    if (err instanceof ApiKeyMissingError) {
      console.error(red('✗ API key not configured'))
      console.error(yellow('  Run: agentcart setup'))
      process.exit(1)
    }
    throw err
  }

  if (!config.email || !config.email_provider) {
    console.error(red('✗ Email not configured'))
    console.error(yellow('  Run: agentcart setup'))
    process.exit(1)
  }

  console.log(green('✓') + ' Config loaded')

  // 2. 确保 Chrome 可用
  try {
    await ensureChrome()
  } catch (err) {
    if (err instanceof ChromeNotFoundError) {
      console.error(red('✗ Chrome not found'))
      console.error(yellow('  Please start Chrome with:'))
      if (isWsl()) {
        console.error(yellow('  chrome.exe --remote-debugging-address=0.0.0.0 --remote-debugging-port=9222'))
      } else {
        console.error(yellow('  chrome.exe --remote-debugging-port=9222'))
      }
      process.exit(1)
    }
    throw err
  }

  // 3. 启动 Fastify 服务器
  server = await createServer()

  const port = config.server_port ?? 3000

  // 4. 打开浏览器 UI
  try {
    const { default: open } = await import('open')
    await open(`http://localhost:${port}`)
  } catch {
    // 打开失败不影响功能
  }

  console.log(bold(green('\n✓ AgentCart is ready!')))
  console.log(`  Open: ${green(`http://localhost:${port}`)}`)
  console.log(`  Press ${yellow('Ctrl+C')} to stop\n`)
}

async function shutdown(signal: string) {
  console.log(`\n${yellow(`→ ${signal} received, shutting down...`)}`)
  try {
    await disconnectAll()
  } catch {
    // ignore
  }
  try {
    await server?.close()
  } catch {
    // ignore
  }
  process.exit(0)
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))

// 顶层错误处理
bootstrap().catch((err) => {
  console.error(red('\n✗ Unexpected error:'), err)
  if (err instanceof EmailConfigMissingError) {
    console.error(yellow('  Run: agentcart setup'))
  }
  process.exit(1)
})
