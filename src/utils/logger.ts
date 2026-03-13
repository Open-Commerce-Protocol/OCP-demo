import fs from 'node:fs'
import path from 'node:path'
import { AGENTCART_HOME } from '../config/user.js'

const LOGS_DIR = path.join(AGENTCART_HOME, 'logs')
let dirEnsured = false

function getLogFile(): string {
  const date = new Date().toISOString().slice(0, 10) // YYYY-MM-DD
  return path.join(LOGS_DIR, `${date}.log`)
}

function ensureDir(): void {
  if (dirEnsured) return
  try {
    fs.mkdirSync(LOGS_DIR, { recursive: true })
    dirEnsured = true
  } catch (err) {
    console.error('[logger] Failed to create log directory:', err)
  }
}

export function logEvent(type: string, data: Record<string, unknown>): void {
  ensureDir()
  const line = JSON.stringify({ ts: new Date().toISOString(), type, data }) + '\n'
  fs.appendFile(getLogFile(), line, (err) => {
    if (err) console.error('[logger] Failed to write log:', err)
  })
}
