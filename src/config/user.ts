import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { ApiKeyMissingError } from '../errors.js'

export const AGENTCART_HOME = path.join(os.homedir(), '.agentcart')

const CONFIG_FILE = path.join(AGENTCART_HOME, 'config.json')

export type SmtpConfig = {
  host: string
  port: number
  secure: boolean
  user: string
  pass: string
}

export type AgentCartConfig = {
  anthropic_api_key: string
  email: string
  email_provider: 'resend' | 'smtp'
  resend_api_key?: string
  smtp?: SmtpConfig
  allowed_domains?: string[]
  cdp_port?: number
  server_port?: number
}

let cached: AgentCartConfig | null = null

export function loadConfig(): AgentCartConfig {
  if (!fs.existsSync(CONFIG_FILE)) {
    throw new ApiKeyMissingError()
  }
  const raw = fs.readFileSync(CONFIG_FILE, 'utf-8')
  const config = JSON.parse(raw) as AgentCartConfig
  if (!config.anthropic_api_key) {
    throw new ApiKeyMissingError()
  }
  return config
}

export function getConfig(): AgentCartConfig {
  if (!cached) {
    cached = loadConfig()
  }
  return cached
}

export function saveConfig(partial: Partial<AgentCartConfig>): void {
  fs.mkdirSync(AGENTCART_HOME, { recursive: true })
  let existing: Partial<AgentCartConfig> = {}
  if (fs.existsSync(CONFIG_FILE)) {
    existing = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8')) as Partial<AgentCartConfig>
  }
  const merged = { ...existing, ...partial }
  fs.writeFileSync(CONFIG_FILE, JSON.stringify(merged, null, 2), 'utf-8')
  cached = null
}
